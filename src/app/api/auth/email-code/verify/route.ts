import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/server/db/mongodb";
import { User } from "@/models/User";
import { EMAIL_REGEX, bumpSessionVersion, normalizeEmail, sessionUserOf, setSessionCookie } from "@/server/auth/auth";
import { consumeEmailCode, isWellFormedCode } from "@/server/auth/email-code";
import { withPublicRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";
import { publicUser } from "@/server/auth/account";

const verifyEmailCodeSchema = z.object({
  email: z.unknown().optional(),
  code: z.unknown().optional(),
  name: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(30).optional(),
});

/**
 * POST /api/auth/email-code/verify { email, code, name?, phone? }
 * A correct code proves the customer owns the address, so we:
 *   1. mark (or create) their account as email-verified, and
 *   2. sign them in — the checkout then places the order as that account.
 */
export const POST = withPublicRoute(
  async (request: NextRequest) => {
    const body = await parseJsonBody(request, verifyEmailCodeSchema);
    const email = normalizeEmail(body.email);
    const code = typeof body.code === "string" ? body.code.trim() : "";

    if (!email || !EMAIL_REGEX.test(email) || !isWellFormedCode(code)) {
      throw Errors.badRequest("Enter the 6-digit code from your email.");
    }

    const ip = clientIp(request);
    const [perEmail, perIp] = await Promise.all([
      rateLimit(`code-verify:email:${hashIp(email)}`, 12, 15 * 60, { failClosed: true }),
      rateLimit(`code-verify:ip:${hashIp(ip)}`, 40, 15 * 60, { failClosed: true }),
    ]);
    if (!perEmail.allowed || !perIp.allowed) {
      const activeLimit = !perEmail.allowed ? perEmail : perIp;
      return createRateLimitResponse(
        activeLimit,
        "Too many verification attempts. Please wait a few minutes and try again."
      );
    }

    const check = await consumeEmailCode(email, code);
    if (check.status === "error") {
      throw Errors.serviceUnavailable(
        "Our verification service is momentarily unavailable. Please try again in a moment."
      );
    }
    if (check.status === "expired") {
      return NextResponse.json(
        { error: "That code has expired. Request a new one.", code: "EXPIRED" },
        { status: 400 }
      );
    }
    if (check.status === "locked") {
      return NextResponse.json(
        { error: "Too many wrong codes. Request a new code.", code: "LOCKED" },
        { status: 429 }
      );
    }
    if (check.status === "invalid") {
      const left = check.attemptsLeft;
      return NextResponse.json(
        {
          error: `That code isn't correct. ${left} ${left === 1 ? "try" : "tries"} left.`,
          code: "INVALID",
          attemptsLeft: left,
        },
        { status: 400 }
      );
    }

    // ── Code is correct: verify / create the account and sign in ──
    await connectToDatabase();
    const name = body.name || "";
    const phone = body.phone || "";

    let user = await User.findOne({ email });
    if (!user) {
      try {
        user = await User.create({
          name: name || email.split("@")[0],
          email,
          password: "", // set later from My Account (or sign in with a code again)
          phone,
          role: "customer",
          emailVerified: true,
          emailVerifiedAt: new Date(),
          source: "checkout",
        });
      } catch {
        user = await User.findOne({ email }); // created by a parallel request
      }
    }
    if (!user) {
      return NextResponse.json({ error: "Unable to verify user account. Please try again." }, { status: 500 });
    }

    if (!user.emailVerified) {
      // Verifying ends sessions issued before for this address.
      bumpSessionVersion(user);
      user.emailVerified = true;
      user.emailVerifiedAt = new Date();
      user.verifyTokenHash = null; // any older link is no longer needed
      user.verifyTokenExpires = null;
    }
    if (name && (!user.name || user.name === user.email.split("@")[0])) user.name = name;
    if (phone) user.phone = phone;
    await user.save();

    const response = NextResponse.json({ ok: true, user: publicUser(user) });
    setSessionCookie(response, sessionUserOf(user));
    return response;
  },
  { autoConnectDb: false, defaultErrorMessage: "Verification failed. Please try again." }
);
