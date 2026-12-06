import crypto from "crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { Order } from "@/models/Order";
import {
  CALL_CONFIRMATION_OPEN_ORDER_STATUSES,
  isCallConfirmationRequired,
  normalizeOrderStatus,
} from "@/lib/orders/workflow";
import { updateAdminOrder, type AdminOrderActor } from "./admin-order-update.service";
import { reply, type OrderServiceResult } from "./service-result";

export type CallOutcome = "confirmed" | "no_answer";

/**
 * Records the result of a confirmation call to a Cash on Delivery customer.
 *
 * - "no_answer" counts the attempt and keeps the order waiting.
 * - "confirmed" unlocks courier booking. A Pending order then moves to
 *   Confirmed through the normal status update, so every workflow rule, the
 *   audit log and auto-booking still apply.
 *
 * To cancel after a call, staff use the existing cancellation action.
 */
export async function recordOrderCallOutcome(
  id: string,
  input: { outcome: CallOutcome; note?: string },
  auth: AdminOrderActor
): Promise<OrderServiceResult> {
  await connectToDatabase();

  const query = mongoose.Types.ObjectId.isValid(id)
    ? { $or: [{ orderNumber: id }, { _id: id }] }
    : { orderNumber: id };

  const order = await Order.findOne(query).lean();
  if (!order) {
    return reply({ error: "Order not found" }, { status: 404 });
  }

  if (!isCallConfirmationRequired(order)) {
    return reply(
      {
        error: "This order is paid or prepaid, so it does not need a confirmation call.",
        code: "CALL_NOT_REQUIRED",
      },
      { status: 409 }
    );
  }

  const orderStatus = normalizeOrderStatus(order.orderStatus);
  if (
    !CALL_CONFIRMATION_OPEN_ORDER_STATUSES.includes(
      orderStatus as (typeof CALL_CONFIRMATION_OPEN_ORDER_STATUSES)[number]
    )
  ) {
    return reply(
      {
        error: "Calls can only be recorded before the order ships.",
        code: "CALL_ORDER_CLOSED",
      },
      { status: 409 }
    );
  }

  if (input.outcome === "confirmed" && order.callConfirmation?.status === "confirmed") {
    return reply({ ok: true, alreadyConfirmed: true, callConfirmation: order.callConfirmation });
  }

  const now = new Date();
  const actor = auth.user || "admin";
  const note = (input.note || "").trim().slice(0, 500);
  const previous = order.callConfirmation ?? null;

  const set: Record<string, unknown> = {
    "callConfirmation.status": input.outcome,
    "callConfirmation.lastAttemptAt": now,
    "callConfirmation.lastAttemptBy": actor,
    "callConfirmation.note": note,
  };
  if (input.outcome === "confirmed") {
    set["callConfirmation.confirmedAt"] = now;
    set["callConfirmation.confirmedBy"] = actor;
  }

  const noteText =
    input.outcome === "confirmed"
      ? `Call confirmed with customer${note ? `: ${note}` : "."}`
      : `Called customer, no answer${note ? `: ${note}` : "."}`;

  // `callConfirmation` defaults to null; create the sub-document first so the
  // dotted updates below have something to write into.
  if (!previous) {
    await Order.updateOne(
      { _id: order._id, callConfirmation: null },
      { $set: { callConfirmation: { status: "pending", attempts: 0 } } }
    );
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id },
    {
      $set: set,
      $inc: { "callConfirmation.attempts": 1 },
      $push: { adminNotes: { id: crypto.randomUUID(), text: noteText, actor, at: now } },
    },
    { returnDocument: "after" }
  ).lean();

  await AdminAuditLog.create({
    tenantId: auth.tenantId,
    actor,
    action: "order.call_confirmation",
    targetType: "order",
    targetId: order.orderNumber,
    before: previous ? { status: previous.status, attempts: previous.attempts } : null,
    after: { outcome: input.outcome, note },
    ip: auth.ip,
    userAgent: auth.userAgent,
  }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

  let statusUpdate: OrderServiceResult | null = null;
  if (input.outcome === "confirmed" && orderStatus === "pending") {
    statusUpdate = await updateAdminOrder(order.orderNumber, { status: "confirmed" }, auth);
  }

  return reply({
    ok: true,
    callConfirmation: updated?.callConfirmation ?? null,
    orderStatus: statusUpdate && statusUpdate.status < 400 ? "confirmed" : order.orderStatus,
    statusUpdate: statusUpdate
      ? { ok: statusUpdate.status < 400, status: statusUpdate.status, data: statusUpdate.data }
      : null,
  });
}
