import { NextRequest, NextResponse } from "next/server";
import { bumpSessionVersion, getSiteUrl, sessionUserOf, setSessionCookie } from "@/server/auth/auth";
import { findUserByToken } from "@/server/auth/account";
import { clientIp, hashIp, rateLimit } from "@/server/security/rate-limit";

/**
 * GET /api/auth/verify?token=… — the link in the verification email.
 * Marks the email verified, signs the customer in, and sends them to
 * /my-account (which prompts for a password if the account has none).
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const redirectTo = (status: string) => new URL(`/my-account?verify=${status}`, getSiteUrl(request));

  try {
    const limit = await rateLimit(
      `auth-verify:ip:${hashIp(clientIp(request))}`,
      30,
      15 * 60
    );
    if (!limit.allowed) {
      return NextResponse.redirect(redirectTo("rate_limited"));
    }

    const user = await findUserByToken("verify", token);
    if (!user) {
      return NextResponse.redirect(redirectTo("invalid"));
    }

    // Verifying ends sessions issued before (e.g. to whoever registered or
    // checked out with this address) and signs in with a fresh one.
    if (!user.emailVerified) bumpSessionVersion(user);
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    user.verifyTokenHash = null; // single use
    user.verifyTokenExpires = null;
    await user.save();

    const response = NextResponse.redirect(redirectTo("success"));
    setSessionCookie(response, sessionUserOf(user));
    return response;
  } catch (error) {
    console.error("Email verification error:", error);
    return NextResponse.redirect(redirectTo("error"));
  }
}
