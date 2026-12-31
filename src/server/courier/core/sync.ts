import { Order } from "@/models/Order";
import { CourierLog } from "@/models/CourierLog";
import { Shipment, type IShipment } from "@/models/Shipment";
import { commitStockForOrder, releaseStockForOrder } from "@/server/products/stock";
import { computeOrderFinancials } from "@/lib/orders/workflow";
import {
  evaluateShipmentTransition,
  isDeliveredStatus,
  type ShipmentStatus,
  type TransitionEvaluation,
} from "../providers/steadfast/utils";

export { evaluateShipmentTransition, type TransitionEvaluation };

function sanitizeRaw(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const clone = { ...(raw as Record<string, unknown>) };
  for (const key of Object.keys(clone)) {
    if (/api[-_]?key|secret|token|authorization/i.test(key)) delete clone[key];
  }
  return clone;
}

/** The identifiers an adapter needs to read this parcel's status. */
export function courierLookup(shipment: Pick<IShipment, "consignmentId" | "trackingCode" | "invoice">) {
  return {
    consignmentId: shipment.consignmentId,
    trackingCode: shipment.trackingCode,
    invoice: shipment.invoice,
  };
}

const LEFT_THE_SHOP = ["picked_up", "in_transit", "out_for_delivery", "return_initiated"];

/** True once the courier has had the parcel, even if it is on hold now. */
function hasLeftTheShop(shipment: IShipment): boolean {
  return (
    LEFT_THE_SHOP.includes(shipment.status) ||
    shipment.events.some((event) => LEFT_THE_SHOP.includes(event.status))
  );
}

export interface ApplyCourierStatusResult {
  changed: boolean;
  rejected?: boolean;
  idempotent?: boolean;
  reason?: string;
}

/**
 * Applies a courier status update to Shipment and Order with comprehensive
 * transition evaluation and audit recording.
 */
export async function applyCourierStatus(
  shipment: IShipment,
  reportedStatus: ShipmentStatus,
  raw?: Record<string, unknown>,
  rawStatus?: string,
  options?: {
    isCourierVerifiedSync?: boolean;
    /** What the rider collected, when the courier said it (partial deliveries). */
    collectedCodAmount?: number | null;
  }
): Promise<ApplyCourierStatusResult> {
  const now = new Date();
  // A parcel cancelled after pickup still exists: it is on its way back.
  const status: ShipmentStatus =
    reportedStatus === "cancelled" && shipment.status !== "cancelled" && hasLeftTheShop(shipment)
      ? "return_initiated"
      : reportedStatus;
  const evaluation = evaluateShipmentTransition(shipment.status, status, {
    isCourierVerifiedSync: options?.isCourierVerifiedSync ?? true,
  });

  // ── Handle Rejected Transitions ──────────────────────────────────────────
  if (!evaluation.allowed) {
    const rejectionNote = `Rejected transition: ${shipment.status} -> ${status} (${evaluation.reason})`;
    shipment.events.push({
      status: shipment.status,
      at: now,
      note: rejectionNote,
      raw: sanitizeRaw(raw),
    });
    shipment.lastSyncedAt = now;
    await shipment.save();

    try {
      await CourierLog.create({
        provider: shipment.provider,
        action: "status_sync",
        orderId: shipment.orderId,
        orderNumber: shipment.orderNumber,
        consignmentId: shipment.consignmentId || "",
        ok: false,
        message: rejectionNote,
        actor: "courier_sync",
      });
    } catch (err) {
      console.warn("[CourierSync] Failed to write rejection CourierLog:", err);
    }

    return { changed: false, rejected: true, reason: evaluation.reason };
  }

  // ── Handle Idempotent Duplicate Status ───────────────────────────────────
  if (evaluation.idempotent) {
    shipment.lastSyncedAt = now;
    shipment.error = null;
    const safeRaw = sanitizeRaw(raw);
    if (safeRaw) shipment.rawResponse = safeRaw;
    await shipment.save();
    return { changed: false, idempotent: true, reason: evaluation.reason };
  }

  // ── Handle Accepted Transition ───────────────────────────────────────────
  // Compare-and-set on the previous status (audit M-3): the webhook, its
  // background re-check and the cron may process one shipment at once. Only
  // the update that still sees the previous status applies the transition and
  // its order and stock side effects; the others stop here.
  const previousStatus = shipment.status;
  const event = {
    status,
    at: now,
    note: rawStatus ? `${rawStatus} (${evaluation.reason})` : evaluation.reason,
    raw: sanitizeRaw(raw),
  };
  const safeRaw = sanitizeRaw(raw);
  const cas = await Shipment.updateOne(
    { _id: shipment._id, status: previousStatus },
    {
      $set: { status, lastSyncedAt: now, error: null, ...(safeRaw ? { rawResponse: safeRaw } : {}) },
      $push: { events: event },
    }
  );
  if (!cas.modifiedCount) {
    return { changed: false, reason: "concurrent_update" };
  }
  // Keep the caller's copy in step with what was stored.
  shipment.set({ status, lastSyncedAt: now, error: null, ...(safeRaw ? { rawResponse: safeRaw } : {}) });
  shipment.events.push(event);
  // Already stored above: a later save() of this document must not write them again.
  for (const path of ["status", "lastSyncedAt", "error", "rawResponse", "events"]) {
    shipment.unmarkModified?.(path);
  }

  try {
    await CourierLog.create({
      provider: shipment.provider,
      action: "status_sync",
      orderId: shipment.orderId,
      orderNumber: shipment.orderNumber,
      consignmentId: shipment.consignmentId || "",
      ok: true,
      message: `Accepted transition from ${previousStatus} to ${status} (${evaluation.reason}).`,
      actor: "courier_sync",
    });
  } catch (err) {
    console.warn("[CourierSync] Failed to write accepted CourierLog:", err);
  }

  const orderUpdate: Record<string, unknown> = {
    shipmentStatus: status,
    providerStatus: rawStatus || String(status),
    courier: shipment.provider,
    consignmentId: shipment.consignmentId || "",
    trackingCode: shipment.trackingCode || "",
    trackingUrl: shipment.trackingCode
      ? `https://steadfast.com.bd/t/${encodeURIComponent(shipment.trackingCode)}`
      : null,
  };

  const order = await Order.findById(shipment.orderId);
  if (!order) return { changed: true, reason: evaluation.reason };

  if (
    (status === "return_initiated" || status === "returned") &&
    order.paymentStatus !== "paid" &&
    !["collected", "settled", "discrepancy"].includes(String(order.codSettlementStatus))
  ) {
    orderUpdate.codSettlementStatus = "none";
  }

  if (status === "cancelled") {
    orderUpdate.shipmentBookingState = "cancelled";
    if (order.paymentStatus !== "paid") {
      orderUpdate.codSettlementStatus = "none";
    }
  } else if (status === "failed" || status === "booking_failed") {
    orderUpdate.shipmentBookingState = "booking_failed";
  } else if (shipment.consignmentId || shipment.trackingCode) {
    orderUpdate.shipmentBookingState = "booked";
  }

  let nextOrderStatus: string | null = null;
  const currentOrderStatus = String(order.orderStatus || "pending");

  if (status === "cancelled") {
    if (currentOrderStatus === "shipped") {
      nextOrderStatus = "ready_to_ship";
      orderUpdate.orderStatus = "ready_to_ship";
    }
  } else if (isDeliveredStatus(status)) {
    if (
      ["pending", "confirmed", "processing", "ready_to_ship", "shipped", "on-hold"].includes(
        currentOrderStatus
      )
    ) {
      nextOrderStatus = "delivered";
      orderUpdate.orderStatus = "delivered";
    }

    // Rule 10: Customer paid COD upon delivery -> collected by courier, NOT yet settled with merchant.
    if (status === "partial_delivered") {
      // Only part of the COD was paid. Record it when Steadfast says how much;
      // otherwise the admin enters it, and nothing is marked paid until then.
      const collected = Math.min(Number(options?.collectedCodAmount) || 0, shipment.codAmount);
      if (collected > 0 && order.paymentStatus !== "paid") {
        const financials = computeOrderFinancials(order);
        const paidAmount = financials.advancePaidAmount + collected;
        orderUpdate.collectedCodAmount = collected;
        orderUpdate.paidAmount = paidAmount;
        orderUpdate.paymentStatus =
          paidAmount >= financials.orderTotal ? "paid" : "partially_paid";
        if (
          order.codSettlementStatus !== "settled" &&
          order.codSettlementStatus !== "discrepancy"
        ) {
          orderUpdate.codSettlementStatus = "collected";
        }
      }
    } else if (shipment.codAmount > 0) {
      const financials = computeOrderFinancials(order);
      if (order.paymentStatus !== "paid") {
        orderUpdate.paymentStatus = "paid";
        orderUpdate.paidAt = order.paidAt || now;
      }
      orderUpdate.paidAmount = Math.max(financials.advancePaidAmount, financials.orderTotal);
      orderUpdate.collectedCodAmount = shipment.codAmount;
      if (
        order.codSettlementStatus !== "settled" &&
        order.codSettlementStatus !== "discrepancy"
      ) {
        orderUpdate.codSettlementStatus = "collected";
      }
    }
  } else if (
    status === "picked_up" ||
    status === "in_transit" ||
    status === "out_for_delivery"
  ) {
    if (
      ["pending", "confirmed", "processing", "ready_to_ship", "on-hold"].includes(
        currentOrderStatus
      )
    ) {
      nextOrderStatus = "shipped";
      orderUpdate.orderStatus = "shipped";
    }
  } else if (
    status === "in_review" ||
    status === "booked" ||
    status === "pickup_pending" ||
    status === "created" ||
    status === "pending"
  ) {
    // Automated sync: Consignment booked -> Order stays Ready to Ship (awaiting physical pickup)
    if (["pending", "confirmed", "processing"].includes(currentOrderStatus)) {
      nextOrderStatus = "ready_to_ship";
      orderUpdate.orderStatus = "ready_to_ship";
    }
  } else if (status === "returned" || status === "return_initiated") {
    // Support legitimate returns from any active or delivered order status
    if (["shipped", "delivered", "completed", "ready_to_ship", "processing", "confirmed"].includes(currentOrderStatus)) {
      nextOrderStatus = "returned";
      orderUpdate.orderStatus = "returned";
    }
  }

  const updateOps: Record<string, unknown> = { $set: orderUpdate };
  if (nextOrderStatus && nextOrderStatus !== currentOrderStatus) {
    updateOps.$push = {
      statusHistory: {
        status: nextOrderStatus,
        previousStatus: currentOrderStatus,
        actor: "courier",
        note: `${shipment.provider} status: ${rawStatus || status} (${evaluation.reason})`,
        source: "courier_sync",
        at: now,
      },
    };
  }

  await Order.updateOne({ _id: order._id }, updateOps);

  if (isDeliveredStatus(status)) {
    await commitStockForOrder(order);
  } else if (status === "returned") {
    await releaseStockForOrder(order);
  }

  return { changed: true, reason: evaluation.reason };
}
