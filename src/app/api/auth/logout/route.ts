import { NextResponse } from "next/server";
import { AUTH_COOKIE_NAME } from "@/server/auth/auth";
import { withPublicRoute } from "@/server/http";

export const POST = withPublicRoute(
  async () => {
    const response = NextResponse.json({ ok: true, message: "Logged out successfully." });
    response.cookies.set(AUTH_COOKIE_NAME, "", {
      httpOnly: true,
      maxAge: 0,
      path: "/",
    });
    return response;
  },
  { autoConnectDb: false, defaultErrorMessage: "Logout failed." }
);
