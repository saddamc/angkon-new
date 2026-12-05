import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getDurablePixelEvents,
  recordPixelEvent,
  clearPixelEvents,
  getPixelSettings,
} from "@/server/meta/pixel/pixel-settings";
import { withAdminRoute, parseJsonBody, parseSearchParams } from "@/server/http";
import { resolveTelemetrySinceDate } from "@/server/meta/analytics-period";

export const dynamic = "force-dynamic";

const eventsQuerySchema = z.object({
  period: z.string().trim().optional().default(""),
  days: z.coerce.number().finite().positive().optional(),
});

const recordEventBodySchema = z.object({
  name: z.string().trim().min(1, "Missing event name"),
  url: z.string().optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  source: z.enum(["test_simulator", "server", "browser"]).optional(),
  testEventCode: z.string().trim().optional(),
  eventId: z.string().optional(),
  status: z.enum(["delivered", "failed", "dispatched"]).optional(),
  error: z.string().optional(),
});

export const GET = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const { period: rawPeriod, days: daysParam } = parseSearchParams(request, eventsQuerySchema);
    const since = resolveTelemetrySinceDate(rawPeriod, daysParam);

    const [settings, durable] = await Promise.all([
      getPixelSettings(tenantId),
      getDurablePixelEvents(tenantId, 250, since),
    ]);

    return NextResponse.json(
      {
        tenantId,
        pixelId: settings.pixelId,
        enabled: settings.enabled,
        testEventCode: settings.testEventCode || "",
        stats: durable.stats,
        deliveryStats: durable.deliveryStats,
        deduplicationStats: durable.deduplicationStats,
        channelStats: durable.channelStats,
        eventChannelStats: durable.eventChannelStats,
        eventLastSeen: durable.eventLastSeen,
        testStats: durable.testStats,
        testEvents: durable.testEvents,
        events: durable.events,
      },
      {
        headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
      }
    );
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false, defaultErrorMessage: "Failed to load events telemetry" }
);

export const POST = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const body = await parseJsonBody(request, recordEventBodySchema);

    const recorded = recordPixelEvent({
      tenantId,
      name: body.name,
      url: body.url || "/",
      parameters: body.parameters ?? {},
      source: body.source ?? "browser",
      testEventCode: body.testEventCode || undefined,
      eventId:
        typeof body.eventId === "string"
          ? body.eventId
          : typeof body.parameters?.eventId === "string"
            ? body.parameters.eventId
            : undefined,
      status: body.status ?? "dispatched",
      error: body.error,
    });

    return NextResponse.json({ success: true, event: recorded });
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false, defaultErrorMessage: "Failed to log event" }
);

export const DELETE = withAdminRoute(
  async (_request: NextRequest, { tenantId }) => {
    await clearPixelEvents(tenantId);
    return NextResponse.json({ success: true, message: "Activity stream cleared" });
  },
  { superAdminOnly: true, requireMetaSuite: true, autoConnectDb: false, defaultErrorMessage: "Failed to clear activity" }
);
