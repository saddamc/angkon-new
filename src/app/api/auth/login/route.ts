import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { User } from "@/models/User";
import { normalizeEmail, setSessionCookie, verifyPassword } from "@/server/auth/auth";
import { publicUser } from "@/server/auth/account";
import {
  clientIp,
  hashIp,
  rateLimitProgressive,
  formatWaitDuration,
  createRateLimitResponse,
} from "@/server/security/rate-limit";
import { securityLog } from "@/server/security/security-log";

const INVALID = "Invalid email or password.";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    // Active Progressive Rate Limiting: 2 min -> 5 min -> 15 min lockout on repeated breaches
    const ip = clientIp(request);
    const [perEmail, perIp] = await Promise.all([
      rateLimitProgressive(`auth-login:email:${hashIp(email)}`, 5, 15 * 60, { failClosed: true }),
      rateLimitProgressive(`auth-login:ip:${hashIp(ip)}`, 25, 15 * 60, { failClosed: true }),
    ]);

    if (!perEmail.allowed || !perIp.allowed) {
      const activeLimit = !perEmail.allowed ? perEmail : perIp;
      return createRateLimitResponse(
        activeLimit,
        `Too many failed login attempts. Please wait ${formatWaitDuration(
          activeLimit.retryAfterSeconds
        )} before trying again.`
      );
    }

    await connectToDatabase();
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.findOne({ email: { $regex: `^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } });
    }

    if (!user) {
      securityLog("auth.invalid_credentials", {
        scope: "customer",
        reason: "unknown-account",
      });
      return NextResponse.json({ error: INVALID }, { status: 401 });
    }

    // Accounts created automatically at checkout have no password until the
    // customer sets one. They can still get in instantly with an email code.
    if (!user.password) {
      return NextResponse.json(
        {
          error: "This account was created with your order and doesn't have a password yet. Use “Sign in with a code” (no password needed), or “Forgot password” to set one.",
          code: "NO_PASSWORD",
        },
        { status: 401 },
      );
    }

    if (!verifyPassword(password, user.password)) {
      securityLog("auth.invalid_credentials", {
        scope: "customer",
        reason: "bad-password",
      });
      return NextResponse.json({ error: INVALID }, { status: 401 });
    }

    const response = NextResponse.json({ ok: true, user: publicUser(user) }, { status: 200 });
    setSessionCookie(response, { id: String(user._id), email: user.email, name: user.name, role: user.role });
    return response;
  } catch (error) {
    console.error("User login error:", error);
    return NextResponse.json({ error: "Login failed. Please try again." }, { status: 500 });
  }
}
