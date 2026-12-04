import { NextRequest, NextResponse } from "next/server";
import { bumpSessionVersion, hashPassword, sessionUserOf, setSessionCookie, validatePassword } from "@/server/auth/auth";
import { findUserByToken, publicUser } from "@/server/auth/account";
import {
  clientIp,
  hashIp,
  rateLimit,
  rateLimitProgressive,
  formatWaitDuration,
  createRateLimitResponse,
} from "@/server/security/rate-limit";

/**
 * GET  /api/auth/reset-password?token=… — check a link is still valid (for the page).
 * POST /api/auth/reset-password { token, password } — set the new password.
 * Using the emailed link proves the customer owns the address, so the email
 * is marked verified and they're signed in.
 */
export async function GET(request: NextRequest) {
  const ip = clientIp(request);
  const limit = await rateLimit(`auth-reset-get:ip:${hashIp(ip)}`, 30, 15 * 60);
  if (!limit.allowed) {
    return createRateLimitResponse(limit, "Too many requests. Please wait a few minutes.");
  }

  const user = await findUserByToken("reset", request.nextUrl.searchParams.get("token"));
  return NextResponse.json({ valid: Boolean(user), email: user?.email ?? null });
}

export async function POST(request: NextRequest) {
  try {
    const ip = clientIp(request);
    const limit = await rateLimitProgressive(`auth-reset-post:ip:${hashIp(ip)}`, 10, 15 * 60, {
      failClosed: true,
    });
    if (!limit.allowed) {
      return createRateLimitResponse(
        limit,
        `Too many password reset attempts. Please wait ${formatWaitDuration(
          limit.retryAfterSeconds
        )} before trying again.`
      );
    }

    const body = await request.json();
    const passwordError = validatePassword(body.password);
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    const user = await findUserByToken("reset", body.token);
    if (!user) {
      return NextResponse.json(
        { error: "This link has expired or was already used. Please request a new one." },
        { status: 400 },
      );
    }

    user.password = hashPassword(body.password);
    bumpSessionVersion(user); // a password reset ends every other session
    user.resetTokenHash = null; // single use
    user.resetTokenExpires = null;
    if (!user.emailVerified) {
      user.emailVerified = true;
      user.emailVerifiedAt = new Date();
      user.verifyTokenHash = null;
      user.verifyTokenExpires = null;
    }
    await user.save();

    const response = NextResponse.json({ ok: true, user: publicUser(user) });
    setSessionCookie(response, sessionUserOf(user));
    return response;
  } catch (error) {
    console.error("Reset password error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
