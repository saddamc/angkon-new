import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { User } from "@/models/User";
import { getSessionUserId, hashPassword, validatePassword, verifyPassword } from "@/server/auth/auth";
import { publicUser } from "@/server/auth/account";
import {
  clientIp,
  hashIp,
  rateLimitProgressive,
  formatWaitDuration,
  createRateLimitResponse,
} from "@/server/security/rate-limit";

/**
 * POST /api/auth/set-password { password, currentPassword? }
 * - Account has a password → currentPassword is required (change password).
 * - Account has none (created at checkout) → the password is saved but the email stays
 *   unverified until the customer follows the emailed verification link.
 */
export async function POST(request: NextRequest) {
  try {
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

    const userId = getSessionUserId(request);
    if (!userId) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    const body = await request.json();
    const passwordError = validatePassword(body.password);
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    await connectToDatabase();
    const user = await User.findById(userId);
    if (!user) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    if (user.password) {
      if (typeof body.currentPassword !== "string" || !verifyPassword(body.currentPassword, user.password)) {
        return NextResponse.json({ error: "Your current password is incorrect." }, { status: 400 });
      }
    }

    // Setting a password never proves ownership of the email. Marking the account verified here
    // would let anyone who typed a stranger's address at checkout claim it as "verified", defeating
    // every verified-email ownership check. Only the emailed link/code may verify the address.
    user.password = hashPassword(body.password);
    await user.save();
    return NextResponse.json({ ok: true, user: publicUser(user) });
  } catch (error) {
    console.error("Set password error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
