import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAdminRoute, parseSearchParams } from "@/server/http";
import { getServerConfig } from "@/server/env/config";
import {
  countErrorsSince,
  getRecentErrors,
  type ErrorSeverity,
} from "@/server/observability/error-buffer";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  severity: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.enum(["INFO", "WARNING", "ERROR", "CRITICAL"]))
    .optional(),
});

/**
 * GET /api/admin/system/errors
 * Superadmin-only feed of recent server & background job errors from the in-memory ring buffer.
 * Stack traces are omitted in production (matching ShaplaTrade's SystemController).
 */
export const GET = withAdminRoute(
  async (request: NextRequest) => {
    const query = parseSearchParams(request, querySchema);
    const limit = query.limit ?? 50;
    const minSeverity = query.severity as ErrorSeverity | undefined;

    const includeStack = !getServerConfig().env.nodeEnvIsProduction;
    const entries = getRecentErrors({ limit, includeStack, minSeverity });

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return NextResponse.json(
      {
        success: true,
        data: {
          entries,
          summary: {
            returned: entries.length,
            seriousCount24h: countErrorsSince(since24h, "ERROR"),
            criticalCount24h: countErrorsSince(since24h, "CRITICAL"),
          },
        },
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  },
  { superAdminOnly: true, autoConnectDb: false }
);
