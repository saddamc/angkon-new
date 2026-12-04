import mongoose from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { Order } from "@/models/Order";
import { computeOrderFinancials } from "@/lib/orders/workflow";
import type { AdminOrderActor } from "./admin-order-update.service";
import { reply, type OrderServiceResult } from "./service-result";

function sanitizeNonNegativeMoney(v: unknown, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n * 100) / 100;
}

/** Records courier COD collection and remittance settlement, separate from payment and delivery status. */
export async function recordCodSettlement(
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

  const prevFinancials = computeOrderFinancials(order);
  const collectedCodAmount = sanitizeNonNegativeMoney(
    body.collectedCodAmount,
    prevFinancials.collectedCodAmount || prevFinancials.expectedCodAmount
  );
  const settledCodAmount = sanitizeNonNegativeMoney(
    body.settledCodAmount,
    prevFinancials.settledCodAmount
  );
  const courierCharge = sanitizeNonNegativeMoney(
    body.courierCharge,
    prevFinancials.courierCharge
  );
  const settlementNote =
    typeof body.settlementNote === "string"
      ? body.settlementNote.trim().slice(0, 300)
      : order.settlementNote || "";

  const actionType = body.markSettled === false ? "collected" : "reconcile";
  let codSettlementStatus: "none" | "expected" | "collected" | "settled" | "discrepancy" =
    "collected";

  const basis = collectedCodAmount > 0 ? collectedCodAmount : prevFinancials.expectedCodAmount;
  const netExpected = Math.max(0, basis - courierCharge);
  const discrepancy = Math.round((netExpected - settledCodAmount) * 100) / 100;

  if (actionType === "reconcile") {
    codSettlementStatus = Math.abs(discrepancy) > 0.01 ? "discrepancy" : "settled";
  } else if (collectedCodAmount === 0 && prevFinancials.expectedCodAmount === 0) {
    codSettlementStatus = "none";
  }

  const now = new Date();
  const updated = await Order.findOneAndUpdate(
    { _id: order._id },
    {
      $set: {
        collectedCodAmount,
        settledCodAmount,
        courierCharge,
        settlementNote,
        codSettlementStatus,
        ...(codSettlementStatus === "settled" || codSettlementStatus === "discrepancy"
          ? { settledAt: now }
          : {}),
      },
    },
    { returnDocument: "after" }
  ).lean();

  try {
    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user || "admin",
      action: "order.cod.settlement_reconcile",
      targetType: "order",
      targetId: order.orderNumber,
      before: {
        collectedCodAmount: prevFinancials.collectedCodAmount,
        settledCodAmount: prevFinancials.settledCodAmount,
        courierCharge: prevFinancials.courierCharge,
        codSettlementStatus: prevFinancials.codSettlementStatus,
      },
      after: {
        collectedCodAmount,
        settledCodAmount,
        courierCharge,
        discrepancyAmount: discrepancy,
        codSettlementStatus,
        settlementNote,
      },
      ip: auth.ip,
      userAgent: auth.userAgent,
    });
  } catch (auditErr) {
    console.warn("Admin audit log write failed:", auditErr);
  }

  return reply({
    ok: true,
    financials: updated ? computeOrderFinancials(updated) : null,
    codSettlementStatus,
    discrepancyAmount: discrepancy,
  });
}
