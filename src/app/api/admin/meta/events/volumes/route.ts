import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getPixelSettings } from "@/server/meta/pixel/pixel-settings";
import { getMetaMarketingSettings } from "@/server/meta/marketing/meta-marketing-settings";
import { resolveEmqTokens } from "@/server/meta/pixel/meta-emq";
import { fetchMetaEventVolumes } from "@/server/meta/pixel/meta-event-volumes";
import { parseSearchParams, withAdminRoute } from "@/server/http";
import { resolveTelemetryDays } from "@/server/meta/analytics-period";

export const dynamic = "force-dynamic";

const volumesQuerySchema = z.object({
  period: z.string().trim().optional().default(""),
  days: z.coerce.number().finite().positive().optional(),
});

/**
 * GET /api/admin/meta/events/volumes
 *
 * Returns Meta's own pixel-fire counts per event name. Always answers 200 with
 * an explicit `ok` flag so the client can distinguish "Meta has no data" from
 * "this token cannot read the stats edge" without treating it as a crash.
 */
export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    try {
      const [settings, marketingSettings] = await Promise.all([
        getPixelSettings(tenantId),
        getMetaMarketingSettings(tenantId).catch(() => null),
      ]);

      const tokens = resolveEmqTokens({
        ...settings,
        marketingApiAccessToken:
          settings.marketingApiAccessToken || marketingSettings?.accessToken || "",
      });

      if (!settings.pixelId || !tokens.primary) {
        return NextResponse.json(
          {
            ok: false,
            reason: "not-configured",
            error:
              "Connect a Meta pixel and save an access token to see Meta-reported event volumes.",
          },
          { status: 200 }
        );
      }

      const { period: rawPeriod, days: daysParam } = parseSearchParams(request, volumesQuerySchema);
      const requestedDays = resolveTelemetryDays(rawPeriod, daysParam);

      const result = await fetchMetaEventVolumes({
        datasetId: settings.pixelId,
        accessToken: tokens.primary,
        fallbackAccessTokens: tokens.fallbacks,
        days: requestedDays,
        timeoutMs: 12_000,
      });

      if (!result.ok) {
        return NextResponse.json(
          { ok: false, reason: result.reason, error: result.message },
          {
            status: 200,
            headers: { "Cache-Control": "private, max-age=60" },
          }
        );
      }

      return NextResponse.json(
        {
          ok: true,
          tokenSource: tokens.source,
          volumes: result.report.volumes,
          startTime: result.report.startTime,
          endTime: result.report.endTime,
          fetchedAt: result.report.fetchedAt,
        },
        { headers: { "Cache-Control": "private, max-age=120" } }
      );
    } catch (error) {
      console.error("[Meta Volumes] GET /api/admin/meta/events/volumes failed:", error);
      return NextResponse.json(
        {
          ok: false,
          reason: "upstream-error",
          error: "Meta event volumes are unavailable right now.",
        },
        { status: 200 }
      );
    }
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false }
);
