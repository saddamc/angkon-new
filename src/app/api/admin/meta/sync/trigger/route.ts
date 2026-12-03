import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { executeMetaSync, MetaSyncType } from "@/server/jobs/meta-sync";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

const syncTriggerSchema = z.object({
  syncType: z
    .enum(["all", "events_reporting", "integrations", "assets", "emq_quality"])
    .optional(),
});

export const POST = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    let syncType: MetaSyncType = "all";
    const rawBody = await request.json().catch(() => null);
    const parsed = syncTriggerSchema.safeParse(rawBody);
    if (parsed.success && parsed.data.syncType) {
      syncType = parsed.data.syncType;
    }

    const result = await executeMetaSync(tenantId, syncType, { forceFresh: true });

    return NextResponse.json(
      {
        ok: result.ok,
        syncType: result.syncType,
        status: result.status,
        lastSyncedAt: result.lastSyncedAt,
        nextSyncAt: result.nextSyncAt,
        durationMs: result.durationMs,
        data: result.data,
        error: result.error,
        errorCode: result.errorCode,
        reason: result.reason,
      },
      {
        status: result.ok ? 200 : result.status === "synchronizing" ? 409 : 502,
      }
    );
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Failed to trigger synchronization",
  }
);
