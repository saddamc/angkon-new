import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { User, IUser } from "@/models/User";
import { getJwtSecret } from "@/server/env";
import { getServerConfig, resolveSiteUrlFromEnv } from "@/server/env/config";

export const AUTH_COOKIE_NAME = "angkon_user_token";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: "customer" | "admin" | "superadmin";
  /** Session version (User.sessionVersion) at issue time. Absent on tokens issued before versions existed. */
  sv?: number;
  iat: number;
  exp: number;
}

/** What a customer session token is issued for. */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "customer" | "admin" | "superadmin";
  /** The account's current User.sessionVersion (0 when unset). */
  sessionVersion?: number;
}

// ── 1. Secure Password Hashing via crypto.scryptSync ─────────────────────────
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return `${salt}:${derivedKey.toString("hex")}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, key] = storedHash.split(":");
    if (!salt || !key) return false;
    const keyBuffer = Buffer.from(key, "hex");
    const derivedKey = crypto.scryptSync(password, salt, 64);
    return crypto.timingSafeEqual(keyBuffer, derivedKey);
  } catch {
    return false;
  }
}

// ── 2. JWT-compatible Token Generation & Verification ─────────────────────────
function base64UrlEncode(str: string): string {
  return Buffer.from(str)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }
  return Buffer.from(base64, "base64").toString("utf-8");
}

export function createAuthToken(user: SessionUser): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email.toLowerCase(),
    name: user.name,
    role: user.role,
    sv: user.sessionVersion ?? 0,
    iat: now,
    exp: now + 60 * 60 * 24 * 30, // 30 days session
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const secret = getJwtSecret();
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${encodedPayload}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  return `${header}.${encodedPayload}.${signature}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [header, payload, signature] = parts;
    const secret = getJwtSecret();
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${header}.${payload}`)
      .digest("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");

    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
      return null;
    }

    const decodedPayload = JSON.parse(base64UrlDecode(payload)) as AuthTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (decodedPayload.exp && decodedPayload.exp < now) {
      return null; // Expired
    }

    return decodedPayload;
  } catch {
    return null;
  }
}

// ── 3. Server Session Resolver ───────────────────────────────────────────────
export async function getCurrentUser(): Promise<IUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    if (!token) return null;

    const payload = verifyAuthToken(token);
    if (!payload?.sub) return null;

    await connectToDatabase();
    const user = await User.findById(payload.sub).select("-password").lean();
    if (!user || !isSessionCurrent(payload, user)) return null;
    return user as unknown as IUser;
  } catch {
    return null;
  }
}

// ── 4. Session cookie helpers ────────────────────────────────────────────────
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export function setSessionCookie(response: NextResponse, user: SessionUser): void {
  response.cookies.set(AUTH_COOKIE_NAME, createAuthToken(user), {
    httpOnly: true,
    secure: getServerConfig().env.nodeEnvIsProduction,
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
  });
}

/**
 * True when a verified token still matches the account: its version equals
 * User.sessionVersion. A token issued before versions existed (no `sv`) is
 * accepted only for a verified email, so sessions handed out for unverified
 * emails (for example at checkout) end now.
 */
export function isSessionCurrent(
  payload: Pick<AuthTokenPayload, "sv">,
  user: { sessionVersion?: number | null; emailVerified?: boolean | null }
): boolean {
  if (payload.sv === undefined || payload.sv === null) {
    return Boolean(user.emailVerified) && !user.sessionVersion;
  }
  return payload.sv === (user.sessionVersion ?? 0);
}

/**
 * User id from the session cookie on an API request, or null. Checks the
 * account still exists and the session has not been ended (session version),
 * so it reads the database.
 */
export async function resolveSessionUserId(request: NextRequest): Promise<string | null> {
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = verifyAuthToken(token);
  if (!payload?.sub) return null;
  await connectToDatabase();
  const user = await User.findById(payload.sub).select("sessionVersion emailVerified").lean();
  if (!user || !isSessionCurrent(payload, user)) return null;
  return payload.sub;
}

/** Ends every session of this account; issue a new cookie afterwards if the caller stays signed in. */
export function bumpSessionVersion(user: { sessionVersion?: number }): void {
  user.sessionVersion = (user.sessionVersion ?? 0) + 1;
}

/** The SessionUser for a user document. */
export function sessionUserOf(user: {
  _id: unknown;
  email: string;
  name: string;
  role: "customer" | "admin" | "superadmin";
  sessionVersion?: number;
}): SessionUser {
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role,
    sessionVersion: user.sessionVersion ?? 0,
  };
}

// ── 5. Passwords ─────────────────────────────────────────────────────────────
export const PASSWORD_MIN_LENGTH = 8;

/** Returns an error message, or null when the password is acceptable. */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
  }
  if (password.length > 128) return "Password is too long.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

// ── 6. One-time email tokens (verification / password reset) ────────────────
// Only the sha256 hash is stored, so a database leak can't be used to verify
// or reset accounts. Tokens are single-use and expire.
export const VERIFY_TOKEN_TTL_MS = 1000 * 60 * 60 * 48; // 48 hours
export const RESET_TOKEN_TTL_MS = 1000 * 60 * 60; // 1 hour
export const EMAIL_RESEND_COOLDOWN_MS = 1000 * 60; // 1 minute between emails

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function generateOneTimeToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(32).toString("base64url");
  return { raw, hash: hashToken(raw) };
}

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** Public base URL for links in emails. Prefer an explicit env var in production. */
export function getSiteUrl(request?: NextRequest): string {
  const fromEnv = resolveSiteUrlFromEnv(process.env, "");
  if (fromEnv) return fromEnv;
  if (request) {
    // The dev server binds to 0.0.0.0, which browsers can't open — prefer the
    // host the visitor actually used (also correct behind Vercel's proxy).
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
    if (host) {
      const proto =
        request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ||
        request.nextUrl.protocol.replace(":", "");
      return `${proto}://${host}`;
    }
    return request.nextUrl.origin;
  }
  return "https://angkon.net";
}

/**
 * Stable, sender-domain-aligned base URL for links placed in email.
 *
 * Do not use a request's raw Host header for email links: local development
 * would put localhost URLs into real mail, and arbitrary hosts can create
 * misleading verification links. ANGKON sends from angkon.net, so email CTAs
 * always resolve to its canonical apex host. EMAIL_SITE_URL may explicitly
 * configure that same verified domain (including its www alias).
 */
export function getEmailSiteUrl(): string {
  const configured = getServerConfig().urls.emailSiteUrl;
  if (configured) {
    try {
      const url = new URL(configured);
      const host = url.hostname.toLowerCase();
      if (
        url.protocol === "https:" &&
        (host === "angkon.net" || host === "www.angkon.net") &&
        !url.username &&
        !url.password
      ) {
        return "https://angkon.net";
      }
    } catch {
      // Invalid email URL configuration falls through to the verified default.
    }
  }
  return "https://angkon.net";
}
