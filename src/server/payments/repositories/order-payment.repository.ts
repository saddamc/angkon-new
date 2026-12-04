import { Types } from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { Order, type IOrder } from "@/models/Order";
import {
  commitStockForOrder,
  releaseStockForOrder,
  reserveStockForOrder,
  restoreReservedItems,
} from "@/server/products/stock";

export class OrderPaymentRepository {
  public static async findByOrderNumber(orderNumber: string): Promise<IOrder | null> {
    await connectToDatabase();
    return await Order.findOne({ orderNumber: orderNumber.trim() });
  }

  /**
   * Settles order payment atomically: changes paymentStatus to "paid" exactly once.
   * Concurrent callbacks or IPN calls that lose the race detect alreadySettled === true.
   */
  public static async settleOrderPayment(args: {
    orderId: string | Types.ObjectId;
    orderNumber: string;
    amount: number;
    paymentId: string | Types.ObjectId;
    valId?: string | null;
    isHighRisk?: boolean;
    actor?: string;
  }): Promise<{
    settled: boolean;
    alreadySettled: boolean;
    /** True when a verified payment could not be applied because the order is closed. */
    orderClosed?: boolean;
    order: IOrder | null;
  }> {
    await connectToDatabase();
    const now = new Date();

    // A cancelled/failed/refunded order, or one whose stock was already given back, must not be
    // flipped to "paid": the units may be resold and nothing would trigger a refund. Those
    // payments are reported via `orderClosed` so the caller can flag them for manual review.
    const claimed = await Order.findOneAndUpdate(
      {
        _id: args.orderId,
        paymentStatus: { $ne: "paid" },
        orderStatus: { $nin: ["cancelled", "failed", "refunded"] },
        $or: [{ stockReleasedAt: null }, { stockReleasedAt: { $exists: false } }],
      },
      {
        $set: {
          paymentStatus: "paid",
          paidAt: now,
          failedAt: null,
          paidAmount: args.amount,
          expectedCodAmount: 0,
          codSettlementStatus: "none",
          paymentId: args.paymentId,
        },
      },
      { new: true }
    );

    if (claimed) {
      // Order status transition: high risk -> "on-hold", safe -> "confirmed"
      // Warehouse processing ("processing") starts only when an admin begins fulfillment.
      const nextOrderStatus = args.isHighRisk ? "on-hold" : "confirmed";
      const note = args.isHighRisk
        ? `SSLCOMMERZ payment verified with HIGH RISK (val_id: ${args.valId || "N/A"}). Held for manual inspection.`
        : `SSLCOMMERZ payment verified (val_id: ${args.valId || "N/A"})`;

      await Order.updateOne(
        { _id: claimed._id, orderStatus: { $in: ["pending", "on-hold"] } },
        {
          $set: { orderStatus: nextOrderStatus },
          $push: {
            statusHistory: {
              status: nextOrderStatus,
              previousStatus: claimed.orderStatus,
              actor: args.actor || "sslcommerz",
              note,
              source: "payment_gateway",
              at: now,
            },
          },
        }
      );

      // Finalize inventory deduction exactly once
      await commitStockForOrder(claimed);

      const refreshed = await Order.findById(claimed._id);
      return { settled: true, alreadySettled: false, order: refreshed };
    }

    const currentOrder = await Order.findById(args.orderId);
    const alreadySettled = currentOrder?.paymentStatus === "paid";
    return {
      settled: false,
      alreadySettled,
      orderClosed: Boolean(currentOrder) && !alreadySettled,
      order: currentOrder,
    };
  }

  /**
   * Prepares a failed online order for a payment retry.
   *
   * A verified failure sets the order to "failed" and returns its stock to inventory. If the
   * customer then pays on a new attempt, settlement only moves "pending"/"on-hold" orders and
   * cannot commit released stock, which left a paid order marked "failed" with its units
   * sellable again. Before a new gateway session opens, take the stock back and reopen the order.
   *
   * No-op for orders that are neither failed nor holding released stock.
   */
  public static async reopenForPaymentRetry(
    order: Pick<IOrder, "_id" | "items" | "orderStatus" | "stockReleasedAt">
  ): Promise<{ ok: true } | { ok: false; itemName?: string }> {
    const stockWasReleased = Boolean(order.stockReleasedAt);
    if (order.orderStatus !== "failed" && !stockWasReleased) return { ok: true };

    await connectToDatabase();

    let reserved: Awaited<ReturnType<typeof reserveStockForOrder>> | null = null;
    if (stockWasReleased) {
      reserved = await reserveStockForOrder(order.items || []);
      if (!reserved.ok) return { ok: false, itemName: reserved.item?.name };
    }

    const now = new Date();
    const reopened = await Order.updateOne(
      {
        _id: order._id,
        paymentStatus: { $ne: "paid" },
        orderStatus: { $in: ["failed", "pending", "on-hold"] },
        ...(stockWasReleased ? { stockReleasedAt: { $ne: null } } : {}),
      },
      {
        $set: {
          orderStatus: "pending",
          paymentStatus: "pending",
          failedAt: null,
          ...(stockWasReleased
            ? { stockReservedAt: now, stockReleasedAt: null, stockCommittedAt: null, stockReleasedProductIds: [] }
            : {}),
        },
        $push: {
          statusHistory: {
            status: "pending",
            previousStatus: order.orderStatus,
            actor: "customer",
            note: "Payment retry started: order reopened and stock re-reserved",
            source: "payment_gateway",
            at: now,
          },
        },
      }
    );

    // A concurrent retry already reopened the order: give back the stock we just took.
    if (!reopened.modifiedCount && reserved && reserved.ok) {
      await restoreReservedItems(reserved.reserved);
    }

    return { ok: true };
  }

  /**
   * Marks an order failed or cancelled, and restores inventory safely.
   */
  public static async markOrderPaymentFailed(args: {
    orderNumber: string;
    status: "failed" | "cancelled";
    reason?: string;
    actor?: string;
  }): Promise<void> {
    await connectToDatabase();
    const now = new Date();
    const nextOrderStatus = args.status === "cancelled" ? "cancelled" : "failed";

    await Order.updateOne(
      {
        orderNumber: args.orderNumber,
        paymentStatus: { $ne: "paid" },
        orderStatus: { $in: ["pending", "on-hold"] },
      },
      {
        $set: {
          paymentStatus: args.status,
          failedAt: args.status === "failed" ? now : null,
          expectedCodAmount: 0,
          codSettlementStatus: "none",
          orderStatus: nextOrderStatus,
        },
        $push: {
          statusHistory: {
            status: nextOrderStatus,
            previousStatus: "pending",
            actor: args.actor || "sslcommerz",
            note: args.reason || `Payment ${args.status}`,
            source: "payment_gateway",
            at: now,
          },
        },
      }
    );

    const order = await Order.findOne({ orderNumber: args.orderNumber });
    if (order && order.paymentStatus !== "paid") {
      await releaseStockForOrder(order);
    }
  }
}
