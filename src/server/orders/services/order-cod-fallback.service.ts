import crypto from "crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { Order } from "@/models/Order";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { computeOrderFinancials } from "@/lib/orders/workflow";
import type { AdminOrderActor } from "./admin-order-update.service";
import { reply, type OrderServiceResult } from "./service-result";

/** Switches an unpaid online order to Cash on Delivery after customer agreement, with audit history. */
export async function applyCodFallback(
  id: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any,
  auth: AdminOrderActor
): Promise<OrderServiceResult> {
  await connectToDatabase();

  const query = mongoose.Types.ObjectId.isValid(id)
    ? { $or: [{ orderNumber: id }, { _id: id }] }
    : { orderNumber: id };

  const order = await Order.findOne(query);
  if (!order) {
    return reply({ error: "Order not found" }, { status: 404 });
  }

  if (["cancelled", "refunded", "failed"].includes(order.orderStatus)) {
    return reply(
      { error: "Cannot switch payment method for a cancelled or refunded order." },
      { status: 400 }
    );
  }

  if (order.paymentStatus === "paid") {
    return reply(
      { error: "Cannot convert a fully paid order to Cash on Delivery." },
      { status: 400 }
    );
  }

  if (order.paymentMethod === "cod") {
    return reply(
      { error: "This order is already set to Cash on Delivery." },
      { status: 400 }
    );
  }

  if (!body.customerAgreed) {
    return reply(
      { error: "Customer consent is required before falling back to Cash on Delivery." },
      { status: 422 }
    );
  }

  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 5) {
    return reply(
      { error: "A clear admin audit reason (min 5 characters) is required." },
      { status: 422 }
    );
  }

  const outstandingCod = Math.max(0, order.total - (order.paidAmount || 0));
  const now = new Date();

  const beforeSnapshot = {
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    expectedCodAmount: order.expectedCodAmount,
    codSettlementStatus: order.codSettlementStatus,
  };

  order.paymentMethod = "cod";
  // An order held open after a failed / cancelled online payment still carries
  // that gateway status; as COD it is simply unpaid until the courier collects.
  if (["pending", "failed", "cancelled"].includes(String(order.paymentStatus))) {
    order.paymentStatus = "unpaid";
    order.failedAt = null;
  }
  order.expectedCodAmount = outstandingCod;
  order.codSettlementStatus = outstandingCod > 0 ? "expected" : "none";

  if (!order.statusHistory) order.statusHistory = [];
  order.statusHistory.push({
    status: order.orderStatus,
    previousStatus: order.orderStatus,
    actor: auth.user || "admin",
    note: `Switched payment method from ${beforeSnapshot.paymentMethod} to COD upon customer agreement: "${reason}"`,
    source: "admin_cod_fallback",
    at: now,
  });

  if (!order.adminNotes) order.adminNotes = [];
  order.adminNotes.push({
    id: crypto.randomUUID(),
    text: `[COD Fallback] Payment method changed to Cash on Delivery with customer agreement. Reason: ${reason}. Collectible COD: ৳${outstandingCod.toLocaleString("en-BD")}.`,
    actor: auth.user || "admin",
    at: now,
  });

  await order.save();

  await AdminAuditLog.create({
    tenantId: auth.tenantId || "angkon-main",
    actor: auth.user || "admin",
    action: "order.payment.cod_fallback",
    targetType: "order",
    targetId: order.orderNumber,
    before: beforeSnapshot,
    after: {
      paymentMethod: "cod",
      paymentStatus: order.paymentStatus,
      expectedCodAmount: outstandingCod,
      codSettlementStatus: order.codSettlementStatus,
      reason,
      customerAgreed: true,
    },
    ip: auth.ip,
    userAgent: auth.userAgent || undefined,
  });

  const updatedFinancials = computeOrderFinancials(order);

  return reply({
    ok: true,
    order: {
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      expectedCodAmount: order.expectedCodAmount,
      codSettlementStatus: order.codSettlementStatus,
      financials: updatedFinancials,
    },
    message: `Order #${order.orderNumber} successfully switched to COD (Collectible: ৳${outstandingCod.toLocaleString("en-BD")}).`,
  });
}
