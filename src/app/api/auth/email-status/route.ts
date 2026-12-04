import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { User } from "@/models/User";
import { EMAIL_REGEX, normalizeEmail } from "@/server/auth/auth";
import {
  clientIp,
  hashIp,
  rateLimitProgressive,
  formatWaitDuration,
  createRateLimitResponse,
} from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/email-status
 * Checks if an email belongs to an existing customer and whether it has been verified.
 *
 * This is an enumeration oracle by nature, so it is rate limited per IP and never returns
 * personal data (the account holder's name is deliberately not disclosed).
 */
export async function POST(request: NextRequest) {
  try {
    const limit = await rateLimitProgressive(`auth-email-status:ip:${hashIp(clientIp(request))}`, 20, 15 * 60, {
      failClosed: true,
    });
    if (!limit.allowed) {
      return createRateLimitResponse(
        limit,
        `Too many lookups. Please wait ${formatWaitDuration(limit.retryAfterSeconds)} before trying again.`
      );
    }

    const body = (await request.json().catch(() => ({}))) as { email?: unknown };
    const email = normalizeEmail(body.email);

    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json({ exists: false, emailVerified: false });
    }

    await connectToDatabase();
    const user = await User.findOne({ email }).select("email emailVerified").lean();

    if (!user) {
      return NextResponse.json({ exists: false, emailVerified: false });
    }

    return NextResponse.json({
      exists: true,
      emailVerified: Boolean(user.emailVerified),
    });
  } catch (err) {
    console.warn("email-status check warning:", err);
    return NextResponse.json({ exists: false, emailVerified: false });
  }
}
