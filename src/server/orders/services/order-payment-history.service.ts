import mongoose from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { reply, type OrderServiceResult } from "./service-result";

/** Admin payment timeline for one order, without gateway session URLs, session-key hashes or raw provider payloads. */
export async function getOrderPaymentHistory(
  id: string
): Promise<OrderServiceResult> {
  await connectToDatabase();

  const query = mongoose.Types.ObjectId.isValid(id)
    ? { $or: [{ orderNumber: id }, { _id: id }] }
    : { orderNumber: id };

  const order = await Order.findOne(query)
    .select("orderNumber paymentMethod paymentStatus orderStatus total paidAt failedAt idempotencyKey")
    .lean();

  if (!order) {
    return reply({ error: "Order not found" }, { status: 404 });
  }

  const payments = await Payment.find({ orderNumber: order.orderNumber })
    .sort({ createdAt: -1 })
    .limit(25)
    .lean();

  return reply(
    {
      order: {
        orderNumber: order.orderNumber,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        total: order.total,
        paidAt: order.paidAt || null,
        failedAt: order.failedAt || null,
      },
      payments: payments.map((payment) => ({
        id: String(payment._id),
        provider: payment.provider,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        tranId: payment.tranId,
        valId: payment.valId || null,
        bankTranId: payment.bankTranId || null,
        cardType: payment.cardType || null,
        cardBrand: payment.cardBrand || null,
        initiatedAt: payment.initiatedAt || null,
        paidAt: payment.paidAt || null,
        failedAt: payment.failedAt || null,
        lastReconciledAt: payment.lastReconciledAt || null,
        reconcileAttempts: payment.reconcileAttempts || 0,
        reconcileNote: payment.reconcileNote || null,
        createdAt: payment.createdAt || null,
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
