import { NextRequest, NextResponse } from "next/server";
import { executeMetaSync } from "@/server/jobs/meta-sync";
import { authorizeCronOrAdmin } from "@/server/security/cron-auth";
import { getCronSecret } from "@/server/env";

export const dynamic = "force-dynamic";

/**
 * GET/POST /api/cron/meta-sync
 *
 * Protected cron trigger for recurring background synchronization.
 * Authorised either by Authorization: Bearer <CRON_SECRET> header, ?secret=<CRON_SECRET> query param,
 * or an active superadmin session cookie.
 */
async function handleCronSync(request: NextRequest) {
  const cronSecret = getCronSecret();
  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET is not configured on the server." },
      { status: 503 }
    );
  }

  // Cron secret, or a super admin session checked against the database.
  const auth = await authorizeCronOrAdmin(request, { requireSuperAdminCookie: true });
  if (!auth.authorized) {
    return NextResponse.json({ ok: false, error: "Unauthorized cron execution" }, { status: 401 });
  }
  const tenantId = auth.tenantId;

  const { searchParams } = new URL(request.url);
  const syncType = (searchParams.get("type") as "all" | "events_reporting" | "integrations" | "assets" | "emq_quality") || "all";

  const result = await executeMetaSync(tenantId, syncType, { forceFresh: false });

  return NextResponse.json({
    ok: result.ok,
    syncType: result.syncType,
    status: result.status,
    lastSyncedAt: result.lastSyncedAt,
    nextSyncAt: result.nextSyncAt,
    durationMs: result.durationMs,
    error: result.error,
  });
}

export async function GET(request: NextRequest) {
  return handleCronSync(request);
}

export async function POST(request: NextRequest) {
  return handleCronSync(request);
}
