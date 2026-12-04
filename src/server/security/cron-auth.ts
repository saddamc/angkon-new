import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminToken } from "@/server/auth/admin-auth";
import { DEFAULT_TENANT_ID } from "@/server/auth/tenant";
import { getCronSecret } from "@/server/env";

function timingSafeEqualString(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface CronAuthOptions {
  /** Allow an authenticated admin/superadmin session cookie as fallback (default: true). */
  allowAdminCookie?: boolean;
  /** Allow `?secret=<CRON_SECRET>` query parameter in addition to Bearer header (default: true). */
  allowQuerySecret?: boolean;
  /** Require superadmin specifically when falling back to admin session cookie (default: false). */
  requireSuperAdminCookie?: boolean;
}

export type CronAuthResult =
  | { authorized: true; tenantId: string; source: "cron_secret" | "admin_session" }
  | { authorized: false; response: NextResponse };

/**
 * Shared fail-closed authorization check for internal cron endpoints and dual cron/admin triggers.
 * Supports constant-time `Authorization: Bearer <CRON_SECRET>` (and optional `?secret=`), plus
 * admin dashboard session fallback when triggered manually by a signed-in administrator.
 */
export async function authorizeCronOrAdmin(
  request: NextRequest,
  options: CronAuthOptions = {}
): Promise<CronAuthResult> {
  const allowAdminCookie = options.allowAdminCookie !== false;
  const allowQuerySecret = options.allowQuerySecret !== false;
  const cronSecret = getCronSecret();

  if (cronSecret) {
    const authHeader = (request.headers.get("authorization") || "").trim();
    const querySecret = allowQuerySecret ? request.nextUrl.searchParams.get("secret") || "" : "";

    if (
      timingSafeEqualString(authHeader, `Bearer ${cronSecret}`) ||
      (allowQuerySecret && timingSafeEqualString(querySecret, cronSecret))
    ) {
      return { authorized: true, tenantId: DEFAULT_TENANT_ID, source: "cron_secret" };
    }
  }

  if (allowAdminCookie) {
    const token = request.cookies.get("nb_admin_token")?.value;
    if (token) {
      const verified = await verifyAdminToken(token);
      const roleAllowed = options.requireSuperAdminCookie
        ? verified.role === "superadmin"
        : verified.role === "admin" || verified.role === "superadmin";

      if (verified.valid && roleAllowed) {
        return {
          authorized: true,
          tenantId: verified.defaultTenant || DEFAULT_TENANT_ID,
          source: "admin_session",
        };
      }
    }
  }

  if (!cronSecret) {
    return {
      authorized: false,
      response: NextResponse.json(
        { ok: false, error: "CRON_SECRET is not configured on the server." },
        { status: 503 }
      ),
    };
  }

  return {
    authorized: false,
    response: NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 }),
  };
}
