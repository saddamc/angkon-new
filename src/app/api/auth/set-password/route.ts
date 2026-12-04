import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/server/db/mongodb";
import { User } from "@/models/User";
import {
  bumpSessionVersion,
  hashPassword,
  resolveSessionUserId,
  sessionUserOf,
  setSessionCookie,
  validatePassword,
  verifyPassword,
} from "@/server/auth/auth";
import { publicUser } from "@/server/auth/account";
import { withPublicRoute, parseJsonBody, Errors } from "@/server/http";
import {
  clientIp,
  hashIp,
  rateLimitProgressive,
  formatWaitDuration,
  createRateLimitResponse,
} from "@/server/security/rate-limit";

const setPasswordBodySchema = z.object({
  password: z.unknown(),
  currentPassword: z.string().optional(),
});

/**
 * POST /api/auth/set-password { password, currentPassword? }
 * - Account has a password -> currentPassword is required (change password).
 * - Account has none (created at checkout) -> the password is saved but the email stays
 *   unverified until the customer follows the emailed verification link.
 */
export const POST = withPublicRoute(
  async (request: NextRequest) => {
    const ip = clientIp(request);
    const limit = await rateLimitProgressive(`auth-set-password:ip:${hashIp(ip)}`, 10, 15 * 60, {
      failClosed: true,
    });
    if (!limit.allowed) {
      return createRateLimitResponse(
        limit,
        `Too many password update attempts. Please wait ${formatWaitDuration(
          limit.retryAfterSeconds
        )} before trying again.`
      );
    }

    const userId = await resolveSessionUserId(request);
    if (!userId) {
      throw Errors.unauthorized("Please sign in first.");
    }

    const body = await parseJsonBody(request, setPasswordBodySchema);
    const passwordError = validatePassword(body.password);
    if (passwordError) {
      throw Errors.badRequest(passwordError);
    }

    await connectToDatabase();
    const user = await User.findById(userId);
    if (!user) {
      throw Errors.unauthorized("Please sign in first.");
    }

    if (user.password) {
      if (typeof body.currentPassword !== "string" || !verifyPassword(body.currentPassword, user.password)) {
        throw Errors.badRequest("Your current password is incorrect.");
      }
    }

    // Setting a password never proves ownership of the email. Marking the account verified here
    // would let anyone who typed a stranger's address at checkout claim it as "verified", defeating
    // every verified-email ownership check. Only the emailed link/code may verify the address.
    user.password = hashPassword(body.password as string);
    bumpSessionVersion(user); // a new password ends every other session
    await user.save();
    const response = NextResponse.json({ ok: true, user: publicUser(user) });
    setSessionCookie(response, sessionUserOf(user)); // the caller stays signed in
    return response;
  },
  { autoConnectDb: false, defaultErrorMessage: "Something went wrong. Please try again." }
);
