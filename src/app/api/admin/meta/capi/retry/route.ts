import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { MetaEventLog } from "@/models/MetaEventLog";
import { sendMetaCapiEvent, MetaCapiEventPayload } from "@/server/meta/capi/meta-capi";
import { Errors, withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

const retryBodySchema = z
  .object({
    logId: z.string().trim().optional(),
    eventId: z.string().trim().optional(),
  })
  .transform((b) => ({
    logId: b.logId || undefined,
    eventId: b.eventId || undefined,
  }));

/**
 * Admin action to manually trigger a retry for a failed or retrying CAPI event.
 * Re-uses the existing log record and its original eventId to guarantee idempotency.
 */
export const POST = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = retryBodySchema.safeParse(rawBody);
    const logId = parsed.success ? parsed.data.logId : undefined;
    const eventId = parsed.success ? parsed.data.eventId : undefined;

    if (!logId && !eventId) {
      throw Errors.badRequest("Missing logId or eventId");
    }

    const query: Record<string, unknown> = {
      tenantId,
      source: "server",
    };
    if (logId) query._id = logId;
    if (eventId) query.eventId = eventId;

    const doc = await MetaEventLog.findOne(query);
    if (!doc) {
      return NextResponse.json({ error: "Event log not found" }, { status: 404 });
    }

    if (doc.status === "processing") {
      throw Errors.conflict("Event is currently being processed by another worker lease.");
    }

    const payload: MetaCapiEventPayload = {
      eventName: doc.eventName,
      eventId: doc.eventId,
      eventTime: doc.eventTime,
      eventSourceUrl: doc.url,
      actionSource: "website",
      customData: doc.parameters as unknown as MetaCapiEventPayload["customData"],
      testEventCode: doc.testEventCode,
      tenantId,
    };

    // Execute delivery attempt using original eventId
    const response = await sendMetaCapiEvent(payload, undefined, undefined, tenantId);
    const updatedDoc = await MetaEventLog.findById(doc._id).lean();

    return NextResponse.json({
      success: response.success,
      status: response.status,
      eventsReceived: response.eventsReceived,
      fbtraceId: response.fbtraceId,
      error: response.error,
      event: updatedDoc,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Failed to retry event dispatch",
  }
);
