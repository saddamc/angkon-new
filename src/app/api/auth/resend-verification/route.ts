import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { User } from "@/models/User";
import { resolveSessionUserId } from "@/server/auth/auth";
import { canSendVerification, issueVerificationEmail } from "@/server/auth/account";
import { withPublicRoute, Errors } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

/** POST /api/auth/resend-verification — signed-in customer asks for a new link. */
export const POST = withPublicRoute(
  async (request: NextRequest) => {
    const ipLimit = await rateLimit(
      `auth-resend-verify:ip:${hashIp(clientIp(request))}`,
      10,
      60 * 60,
      { failClosed: true }
    );
    if (!ipLimit.allowed) {
      return createRateLimitResponse(
        ipLimit,
        "Too many verification emails requested. Please wait before trying again."
      );
    }

    const userId = await resolveSessionUserId(request);
    if (!userId) {
      throw Errors.unauthorized("Please sign in first.");
    }

    await connectToDatabase();
    const user = await User.findById(userId);
    if (!user) {
      throw Errors.unauthorized("Please sign in first.");
    }
    if (user.emailVerified) {
      return NextResponse.json({ ok: true, alreadyVerified: true });
    }
    if (!canSendVerification(user)) {
      throw Errors.rateLimited(
        "A link was sent less than a minute ago. Please wait a moment and check your inbox and spam folder."
      );
    }

    const result = await issueVerificationEmail(user, request, "resend");
    if (!result.success) {
      console.warn("Resend verification email failed:", result.error);
      const errMsg =
        result.error === "Missing RESEND_API_KEY"
          ? "Email service not configured (RESEND_API_KEY is missing in production environment variables)."
          : result.error || "We couldn't send the email right now. Please try again shortly.";
      throw Errors.serviceUnavailable(errMsg);
    }
    return NextResponse.json({ ok: true });
  },
  { autoConnectDb: false, defaultErrorMessage: "Something went wrong. Please try again." }
);
