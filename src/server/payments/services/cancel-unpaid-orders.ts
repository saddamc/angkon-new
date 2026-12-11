import { Order } from "@/models/Order";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { connectToDatabase } from "@/server/db/mongodb";
import { PAYMENT_CONSTANTS } from "../constants";
import { PaymentAttemptRepository } from "../repositories/payment-attempt.repository";
import { OrderPaymentRepository } from "../repositories/order-payment.repository";
import { PaymentEventRepository } from "../repositories/payment-event.repository";

/**
 * Grace-period auto-cancel for unpaid online orders.
 *
 * After an attempt closes (failed / cancelled / expired) the order is retained
 * for `PAYMENT_ORDER_GRACE_MINUTES` (default 60). If it is still unpaid and open
 * when the grace elapses, it is cancelled exactly once and its stock released.
 * A late verified success always wins: paid / partially-paid orders are never
 * touched here, and a newer live attempt blocks cancellation.
 */
const CLOSED_ATTEMPT_STATUSES = ["failed", "cancelled", "expired"];
/** Upper bound on open orders inspected per run. */
const MAX_SCAN = 500;

export class CancelUnpaidOrdersService {
  private static lastOpportunisticRunAt = 0;
  private static readonly OPPORTUNISTIC_INTERVAL_MS = 5 * 60 * 1000;

  /** Cheap throttled entry point for request paths (status polling). */
  public static async maybeRunOpportunistic(): Promise<void> {
    const now = Date.now();
    if (now - CancelUnpaidOrdersService.lastOpportunisticRunAt < CancelUnpaidOrdersService.OPPORTUNISTIC_INTERVAL_MS) {
      return;
    }
    CancelUnpaidOrdersService.lastOpportunisticRunAt = now;
    await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(10);
  }

  public static async cancelStaleUnpaidOrders(
    maxBatch: number = 50,
  ): Promise<{ cancelledCount: number }> {
    await connectToDatabase();
    const cutoff = new Date(Date.now() - PAYMENT_CONSTANTS.ORDER_GRACE_MINUTES * 60 * 1000);

    // Scan OPEN unpaid online orders, not the attempt history. Open orders leave
    // this set once they are paid or closed, so the scan never fills up with old,
    // already-handled rows and newer orders are always reached.
    const candidates = await Order.find({
      paymentMethod: { $ne: "cod" },
      orderStatus: { $in: ["pending", "on-hold"] },
      paymentStatus: { $nin: ["paid", "partially_paid", "refunded", "partially_refunded"] },
      createdAt: { $lte: cutoff },
    })
      .sort({ createdAt: 1 })
      .limit(MAX_SCAN);

    let cancelledCount = 0;

    for (const order of candidates) {
      if (cancelledCount >= maxBatch) break;

      // The newest attempt decides. It must be closed, and closed for longer than
      // the grace period; a live or recent attempt means the customer may still pay.
      const attempt = await PaymentAttemptRepository.findLatestByOrderNumber(order.orderNumber);
      if (!attempt) continue;
      if (!CLOSED_ATTEMPT_STATUSES.includes(String(attempt.status))) continue;
      if (!attempt.updatedAt || new Date(attempt.updatedAt) > cutoff) continue;

      await OrderPaymentRepository.markOrderPaymentFailed({
        orderNumber: order.orderNumber,
        status: "cancelled",
        reason: `Unpaid after ${PAYMENT_CONSTANTS.ORDER_GRACE_MINUTES} minute grace period`,
        actor: "grace_cancel_job",
      });

      const after = await Order.findOne({ orderNumber: order.orderNumber });
      if (!after || after.orderStatus !== "cancelled") continue;
      cancelledCount++;

      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        tranId: attempt.tranId,
        eventType: "order_auto_cancelled",
        source: "grace_cancel_job",
        metadata: {
          graceMinutes: PAYMENT_CONSTANTS.ORDER_GRACE_MINUTES,
          attemptStatus: attempt.status,
        },
      });

      await AdminAuditLog.create({
        actor: "system:grace_cancel",
        action: "order.auto_cancel_unpaid",
        targetType: "order",
        targetId: order.orderNumber,
        before: { orderStatus: order.orderStatus, paymentStatus: order.paymentStatus },
        after: { orderStatus: "cancelled", graceMinutes: PAYMENT_CONSTANTS.ORDER_GRACE_MINUTES },
      }).catch((err) => console.warn("Grace-cancel audit log failed:", err));
    }

    return { cancelledCount };
  }
}
