import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { drainMetaCapiQueue } from "@/server/meta/capi/meta-capi";
import { requireSuperAdminSession } from "@/server/auth/admin-auth";
import { parseSearchParams, withPublicRoute } from "@/server/http";
import { authorizeCronOrAdmin } from "@/server/security/cron-auth";

export const dynamic = "force-dynamic";

const drainQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional().default(15),
});

/**
 * Scheduled / Administrative endpoint for processing queued & retrying CAPI events.
 * Accepts:
 * - Cron runner Authorization header matching CRON_SECRET
 * - Superadmin session (via requireSuperAdminSession, enforcing Meta Suite tenant checks)
 */
export const POST = withPublicRoute(
  async (request: NextRequest) => {
    const cronAuth = await authorizeCronOrAdmin(request, {
      allowAdminCookie: false,
      allowQuerySecret: false,
    });

    let tenantId: string;
    if (cronAuth.authorized) {
      tenantId = cronAuth.tenantId;
    } else {
      const adminAuth = await requireSuperAdminSession(request);
      if (!adminAuth.authorized) {
        return adminAuth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      tenantId = adminAuth.tenantId;
    }

    const { limit } = parseSearchParams(request, drainQuerySchema);
    const result = await drainMetaCapiQueue(tenantId, limit);

    return NextResponse.json({
      success: true,
      tenantId,
      ...result,
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Failed to process queue" }
);
