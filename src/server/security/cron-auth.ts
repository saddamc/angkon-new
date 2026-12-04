import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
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
  | {
      authorized: true;
      tenantId: string;
      source: "cron_secret" | "admin_session";
      /** The administrator's identifier when `source` is "admin_session". */
      user?: string;
    }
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

  // Admin fallback: the full session guard, so a suspended or demoted admin
  // is refused even with an unexpired cookie, and the role comes from the
  // database rather than the token claim.
  if (allowAdminCookie && request.cookies.get("nb_admin_token")?.value) {
    const session = await requireAdminSessionCore(request);
    const roleAllowed = options.requireSuperAdminCookie
      ? session.role === "superadmin"
      : session.role === "admin" || session.role === "superadmin";

    if (session.authorized && roleAllowed) {
      return {
        authorized: true,
        tenantId: session.tenantId || DEFAULT_TENANT_ID,
        source: "admin_session",
        user: session.user,
      };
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
