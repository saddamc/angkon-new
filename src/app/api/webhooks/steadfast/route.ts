import crypto from "crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { Shipment } from "@/models/Shipment";
import { CourierLog } from "@/models/CourierLog";
import { getCourierAdapter } from "@/server/courier";
import { applyCourierStatus, courierLookup } from "@/server/courier/core/sync";
import { mapSteadfastStatus, type ShipmentStatus } from "@/server/courier/providers/steadfast/utils";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";
import { getServerConfig } from "@/server/env/config";

export const dynamic = "force-dynamic";

/**
 * Statuses the body alone never applies. They move money or stock, or (pending,
 * cancelled, unknown) do not say where the parcel is; the API re-check does.
 */
const NEEDS_COURIER_CONFIRMATION: ShipmentStatus[] = [
  "delivered",
  "partial_delivered",
  "return_initiated",
  "returned",
  "cancelled",
  "pickup_pending",
  "unknown",
];

/**
 * Steadfast delivery webhook.
 *
 * Production Reliability Guarantees:
 *  1. Authenticates via HMAC-SHA256 `x-steadfast-signature`, `Authorization: Bearer <token>`,
 *     or `?token=` query parameter against STEADFAST_WEBHOOK_TOKEN / STEADFAST_WEBHOOK_SECRET.
 *  2. Constant-time timingSafeEqual verification with length check.
 *  3. Durably persists the event to CourierLog and Shipment timeline.
 *  4. Evaluates status transitions via the finite state engine (preventing regression from
 *     delivered, while supporting legitimate returns). The body's status is applied as
 *     unverified. Statuses with money or stock effects, or an unclear meaning, are never
 *     taken from the body: the background re-check applies them once the Steadfast API
 *     confirms them (audit M-2). The same goes for events without a status, such as
 *     `tracking_update`.
 *  5. Synchronous re-fetch is REMOVED from the critical path: returns HTTP 200 immediately
 *     after local persistence so Steadfast never times out or drops notifications.
 *  6. Optional background tracking reconciliation executes asynchronously via Next.js `after()`.
 *  7. Unknown consignments and account events (payouts, pickups) return HTTP 200 with `{ ok: true, ignored: true }` to prevent
 *     infinite retry loops from the courier gateway.
 */
export async function POST(request: NextRequest) {
  // Webhooks are authenticated below by HMAC/token, so the IP ceiling is a
  // coarse flood guard, not a customer-facing limit. Hashing avoids storing
  // raw courier IPs.
  const limit = await rateLimit(
    `steadfast:webhook:${hashIp(clientIp(request))}`,
    600,
    60
  );
  if (!limit.allowed) {
    return createRateLimitResponse(limit, "Too many webhook requests.");
  }

  const raw = await request.text();
  const secret = getServerConfig().courier.steadfastWebhookToken;

  if (!secret) {
    return NextResponse.json(
      { error: "Steadfast webhook secret is not configured." },
      { status: 503 }
    );
  }

  // ── Authentication Check ───────────────────────────────────────────────────
  const signature = (request.headers.get("x-steadfast-signature") || "").trim();
  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const token = new URL(request.url).searchParams.get("token") || "";
  const expectedHmac = crypto.createHmac("sha256", secret).update(raw).digest("hex");

  const safeEqual = (a: string, b: string) =>
    typeof a === "string" &&
    typeof b === "string" &&
    a.length > 0 &&
    a.length === b.length &&
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

  const signatureValid = safeEqual(signature, expectedHmac);
  const bearerValid = safeEqual(bearerToken, secret);
  const tokenValid = safeEqual(token, secret);

  if (!signatureValid && !bearerValid && !tokenValid) {
    return NextResponse.json({ error: "Invalid webhook credentials." }, { status: 401 });
  }

  // ── Payload Parsing & Normalization ────────────────────────────────────────
  let payload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const read = (keys: string[]) => {
    for (const key of keys) {
      const value = payload[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }
    return "";
  };

  const consignmentId = read(["consignment_id", "consignmentId", "cid"]);
  const trackingCode = read(["tracking_code", "trackingCode"]);
  const orderNumber = read(["invoice", "order_number", "orderNumber"]);
  // Only a delivery_status event (or an old body without a type) carries the
  // parcel's status; in other events "status" means something else.
  const eventType = read(["notification_type"]);
  const rawStatus =
    !eventType || eventType === "delivery_status"
      ? read(["status", "delivery_status", "deliveryStatus"])
      : "";

  if (!consignmentId && !trackingCode && !orderNumber) {
    if (eventType) return NextResponse.json({ ok: true, ignored: true });
    return NextResponse.json(
      { error: "No consignment identifier in the payload." },
      { status: 400 }
    );
  }

  const normalizedStatus = rawStatus ? mapSteadfastStatus(rawStatus) : null;
  const collectedCodAmount =
    normalizedStatus === "partial_delivered" ? Number(read(["cod_amount"])) || null : null;

  try {
    await connectToDatabase();

    // An order booked twice has two parcels: the parcel's own id decides, and
    // the invoice only when the event has no id.
    const parcelIds = [
      ...(consignmentId ? [{ consignmentId }] : []),
      ...(trackingCode ? [{ trackingCode }] : []),
    ];
    const shipment = parcelIds.length
      ? await Shipment.findOne({ provider: "steadfast", $or: parcelIds })
      : await Shipment.findOne({
          provider: "steadfast",
          $or: [{ invoice: orderNumber }, { orderNumber }],
        }).sort({ createdAt: -1 });

    // Durable logging of incoming webhook event
    try {
      await CourierLog.create({
        provider: "steadfast",
        action: "webhook",
        orderId: shipment?.orderId || null,
        orderNumber: shipment?.orderNumber || orderNumber || "",
        consignmentId: shipment?.consignmentId || consignmentId || "",
        ok: true,
        message: `Webhook received for ${orderNumber || consignmentId}: ${eventType || "delivery_status"} status=${rawStatus || "none"} (mapped=${normalizedStatus || "none"})`,
        actor: "steadfast_webhook",
      });
    } catch (logErr) {
      console.warn("[Steadfast Webhook] Failed to write CourierLog:", logErr);
    }

    // A booking whose answer was lost has no parcel id yet: booking again links it.
    if (!shipment || (!shipment.consignmentId && !shipment.trackingCode)) {
      // Return 200 ignored so Steadfast does not retry unknown consignments forever
      return NextResponse.json({ ok: true, ignored: true });
    }

    const syncResult =
      !normalizedStatus || NEEDS_COURIER_CONFIRMATION.includes(normalizedStatus)
        ? { changed: false, deferred: true, reason: "awaiting_courier_confirmation" }
        : await applyCourierStatus(shipment, normalizedStatus, payload, rawStatus, {
            isCourierVerifiedSync: false,
          });

    // Asynchronous background tracking reconciliation:
    // Does NOT block HTTP 200 response to Steadfast
    const runAsyncReconciliation = async () => {
      try {
        // Same adapter choice as the courier-sync cron: a live shipment is
        // checked against the live API even when live booking is off.
        const adapter = getCourierAdapter("steadfast", {
          mode: shipment.mode,
          forceLive: shipment.mode === "live" || shipment.isMock === false,
        });
        if (adapter.isConfigured()) {
          const freshStatus = await adapter.getStatus(courierLookup(shipment));
          if (freshStatus.ok && freshStatus.status) {
            // Apply verified fresh details
            const reloaded = await Shipment.findById(shipment._id);
            if (reloaded) {
              await applyCourierStatus(
                reloaded,
                freshStatus.status,
                freshStatus.raw,
                freshStatus.rawStatus,
                { collectedCodAmount }
              );
            }
          }
        }
      } catch (asyncErr) {
        console.warn("[Steadfast Webhook] Async background reconciliation error:", asyncErr);
      }
    };

    try {
      after(runAsyncReconciliation);
    } catch {
      // Outside a request scope (scripts, tests): run it without blocking.
      void runAsyncReconciliation();
    }

    return NextResponse.json({
      ok: true,
      status: normalizedStatus,
      changed: syncResult.changed,
      deferred: "deferred" in syncResult ? syncResult.deferred : false,
      duplicate: "idempotent" in syncResult ? (syncResult.idempotent ?? false) : false,
      rejected: "rejected" in syncResult ? (syncResult.rejected ?? false) : false,
      reason: syncResult.reason,
    });
  } catch (error) {
    console.error("[Steadfast Webhook] processing error:", error);
    try {
      await CourierLog.create({
        provider: "steadfast",
        action: "webhook",
        orderNumber: orderNumber || "",
        consignmentId: consignmentId || "",
        ok: false,
        message: error instanceof Error ? error.message : "Webhook processing exception",
        actor: "steadfast_webhook",
      });
    } catch {
      // Ignore secondary log error
    }
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
