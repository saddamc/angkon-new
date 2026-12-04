import { NextRequest, NextResponse } from "next/server";
import nodeCrypto from "crypto";
import { clientIp } from "@/server/security/client-ip";
import {
  hashIp,
  rateLimitProgressive,
  formatWaitDuration,
  createRateLimitResponse,
} from "@/server/security/rate-limit";
import { securityLog } from "@/server/security/security-log";
import { connectToDatabase } from "@/server/db/mongodb";
import { User } from "@/models/User";
import { verifyPassword } from "@/server/auth/auth";
import { RateLimitBucket } from "@/models/RateLimitBucket";
import { getJwtSecret } from "@/server/env";
import { getServerConfig } from "@/server/env/config";
import { isInfrastructureError, recordError } from "@/server/observability/error-buffer";

/** Constant-time string comparison to prevent timing side-channel attacks */
function timingSafeEqualStr(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return nodeCrypto.timingSafeEqual(bufA, bufB);
}

/**
 * Base64 of UTF-8 bytes. Plain btoa() throws on any character above Latin-1 (e.g. a Bengali
 * display name), which made login fail with a 500. ASCII payloads encode exactly as before,
 * so tokens issued earlier still verify.
 */
function base64Utf8(value: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
}

function decodeBase64Utf8(value: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
}

// ── Minimal HMAC-SHA256 token (no external package needed) ──────────────────
async function sign(payload: Record<string, unknown>, secret: string): Promise<string> {
  const header = base64Utf8(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64Utf8(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return `${data}.${sigB64}`;
}

async function verify(token: string, secret: string): Promise<Record<string, unknown> | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const data = `${header}.${body}`;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const expectedSig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
    const expectedSigB64 = btoa(String.fromCharCode(...new Uint8Array(expectedSig)));
    if (!timingSafeEqualStr(sig, expectedSigB64)) return null;
    const payload = JSON.parse(decodeBase64Utf8(body));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// GET /api/admin/login — check auth status
export async function GET(request: NextRequest) {
  const token = request.cookies.get("nb_admin_token")?.value;
  if (!token) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  let payload: Record<string, unknown> | null = null;
  try {
    payload = await verify(token, getJwtSecret());
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  if (!payload) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  // A suspended account must lose access immediately, even with a live token.
  try {
    await connectToDatabase();
    const identifier = String(payload.sub || "").trim();
    const account = await User.findOne({
      $or: [{ email: identifier.toLowerCase() }, { name: identifier }],
    })
      .select("name role isActive")
      .lean();
    if (!account || account.isActive === false) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }
    return NextResponse.json({
      authenticated: true,
      user: payload.sub,
      name: account.name || payload.name,
      role: account.role || payload.role || "admin",
    });
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
}

// POST /api/admin/login — authenticate
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Missing credentials" }, { status: 400 });
    }

    const { username, password } = body as Record<string, unknown>;

    if (!username || !password) {
      return NextResponse.json({ error: "Missing credentials" }, { status: 400 });
    }

    const inputIdentifier = String(username).trim();
    const inputPassword = String(password);

    if (!inputIdentifier || !inputPassword) {
      return NextResponse.json({ error: "Missing credentials" }, { status: 400 });
    }

    // ── Rate Limiting (Dual: Account + Client IP) ───────────────────────────
    const ip = clientIp(request);
    const hashedIp = hashIp(ip);
    const hashedIdentifier = hashIp(inputIdentifier.toLowerCase());

    const rateLimitTasks = [
      rateLimitProgressive(`admin-login:account:${hashedIdentifier}`, 5, 15 * 60, {
        failClosed: true,
      }),
    ];

    if (ip !== "unknown") {
      rateLimitTasks.push(
        rateLimitProgressive(`admin-login:ip:${hashedIp}`, 10, 15 * 60, {
          failClosed: true,
        })
      );
    }

    const [accountLimit, ipLimit] = await Promise.all(rateLimitTasks);
    const activeLimit = !accountLimit.allowed
      ? accountLimit
      : ipLimit && !ipLimit.allowed
      ? ipLimit
      : null;

    if (activeLimit) {
      // If the rate limit store is degraded (MongoDB timeout / outage),
      // fail closed with 503 Service Unavailable, NOT a misleading 429 rate limit error.
      if (activeLimit.degraded) {
        securityLog("rate_limit.degraded_fail_closed", {
          scope: "admin_login",
          account: hashedIdentifier,
        });
        recordError({
          timestamp: new Date().toISOString(),
          method: "POST",
          url: "/api/admin/login",
          statusCode: 503,
          message: "Rate-limit store unavailable (MongoDB degraded)",
          code: "RATE_LIMIT_STORE_UNAVAILABLE",
          severity: "CRITICAL",
        });
        return NextResponse.json(
          {
            error:
              "Authentication service is temporarily unavailable. Please try again shortly.",
          },
          { status: 503 }
        );
      }

      return createRateLimitResponse(
        activeLimit,
        `Too many admin login attempts. Please try again in ${formatWaitDuration(
          activeLimit.retryAfterSeconds
        )}.`
      );
    }

    let authenticatedAdmin: { sub: string; name: string; role: "admin" | "superadmin" } | null = null;

    // ── 1. Database-backed Administrator Authentication (Primary & Secure) ──
    try {
      await connectToDatabase();
      const dbUser = await User.findOne({
        $or: [
          { email: inputIdentifier.toLowerCase() },
          { name: { $regex: new RegExp(`^${inputIdentifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } },
        ],
      }).select("+password");

      if (dbUser) {
        if (dbUser.role !== "admin" && dbUser.role !== "superadmin") {
          // Account exists but does not have admin permissions
          await new Promise((r) => setTimeout(r, 400));
          return NextResponse.json(
            { error: "Access denied: Account does not have administrator privileges." },
            { status: 403 }
          );
        }

        if (dbUser.isActive === false) {
          await new Promise((r) => setTimeout(r, 400));
          return NextResponse.json(
            {
              error:
                "This administrator account is suspended. Contact a super administrator to restore access.",
            },
            { status: 403 }
          );
        }

        if (dbUser.password && verifyPassword(inputPassword, dbUser.password)) {
          authenticatedAdmin = {
            sub: dbUser.email || dbUser.name,
            name: dbUser.name || (dbUser.role === "superadmin" ? "Super Admin" : "Administrator"),
            role: dbUser.role as "admin" | "superadmin",
          };
        }
      }
    } catch (dbErr) {
      console.error("Admin DB auth check error:", dbErr);
      recordError({
        timestamp: new Date().toISOString(),
        method: "POST",
        url: "/api/admin/login",
        statusCode: isInfrastructureError(dbErr) ? 503 : 500,
        message: dbErr instanceof Error ? dbErr.message : "Admin DB auth check error",
        code: isInfrastructureError(dbErr) ? "DATABASE_UNAVAILABLE" : "ADMIN_AUTH_DB_ERROR",
        stack: dbErr instanceof Error ? dbErr.stack : undefined,
        severity: isInfrastructureError(dbErr) ? "CRITICAL" : "ERROR",
      });
    }

    if (!authenticatedAdmin) {
      await new Promise((r) => setTimeout(r, 400));
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    // Reset failed rate limit counters on successful authentication. The
    // limiter keys include the window start, so exact current/previous buckets
    // must be removed; the old un-suffixed delete never matched.
    try {
      const windowMs = 15 * 60 * 1000;
      const currentWindowStart = Math.floor(Date.now() / windowMs) * windowMs;
      const bucketKeysToDelete = [
        `admin-login:account:${hashedIdentifier}:${currentWindowStart}`,
        `admin-login:account:${hashedIdentifier}:${currentWindowStart - windowMs}`,
      ];
      if (ip !== "unknown") {
        bucketKeysToDelete.push(
          `admin-login:ip:${hashedIp}:${currentWindowStart}`,
          `admin-login:ip:${hashedIp}:${currentWindowStart - windowMs}`
        );
      }
      await RateLimitBucket.deleteMany({
        key: {
          $in: bucketKeysToDelete,
        },
      });
    } catch {
      // ignore
    }

    const { env: envCfg } = getServerConfig();
    const primaryTenant = envCfg.primaryTenantId;
    const token = await sign(
      {
        sub: authenticatedAdmin.sub,
        name: authenticatedAdmin.name,
        role: authenticatedAdmin.role,
        authorizedTenants: [primaryTenant],
        defaultTenant: primaryTenant,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 8, // 8 hours
      },
      getJwtSecret(),
    );

    const response = NextResponse.json({
      ok: true,
      user: authenticatedAdmin.sub,
      name: authenticatedAdmin.name,
      role: authenticatedAdmin.role,
    });

    // HttpOnly cookie — not accessible from JS (XSS-safe)
    response.cookies.set("nb_admin_token", token, {
      httpOnly: true,
      secure: envCfg.nodeEnvIsProduction,
      sameSite: "lax",
      maxAge: 60 * 60 * 8, // 8 hours
      path: "/",
    });
    return response;
  } catch (err) {
    recordError({
      timestamp: new Date().toISOString(),
      method: "POST",
      url: "/api/admin/login",
      statusCode: 500,
      message: err instanceof Error ? err.message : "Login failed",
      code: "INTERNAL_ERROR",
      stack: err instanceof Error ? err.stack : undefined,
      severity: "ERROR",
    });
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}

// DELETE /api/admin/login — logout
export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set("nb_admin_token", "", { httpOnly: true, maxAge: 0, path: "/" });
  return response;
}
