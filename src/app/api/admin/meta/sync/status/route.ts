import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getMetaSyncSnapshot } from "@/server/jobs/meta-sync";
import { parseSearchParams, withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

const syncStatusQuerySchema = z.object({
  type: z
    .enum(["all", "events_reporting", "integrations", "assets", "emq_quality"])
    .optional()
    .default("all"),
});

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const { type: syncType } = parseSearchParams(request, syncStatusQuerySchema);
    const snapshot = await getMetaSyncSnapshot(tenantId, syncType);

    return NextResponse.json(
      {
        ok: true,
        tenantId,
        syncType,
        ...snapshot,
      },
      {
        headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
      }
    );
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Failed to load synchronization snapshot",
  }
);
