import type { FinalizePaymentInput, FinalizePaymentResult } from "../types";
import type { IPaymentAttempt } from "@/models/PaymentAttempt";
import type { IOrder } from "@/models/Order";
import { PaymentAttemptRepository } from "../repositories/payment-attempt.repository";
import { PaymentEventRepository } from "../repositories/payment-event.repository";
import { OrderPaymentRepository } from "../repositories/order-payment.repository";
import { isSuccessfulStatus, normalizePaymentStatus } from "../domain/payment-state-machine";
import { sendVerifiedPurchaseCapi } from "./payment-capi";
import { dispatchVerifiedPaidInvoiceEmails, dispatchPaymentReviewAdminAlert, type OrderEmailSnapshot } from "@/server/email/email-outbox.service";

/** Snapshot for admin-only payment-review alerts. Tolerates partial order docs. */
export function reviewSnapshot(order: IOrder, attempt: IPaymentAttempt, reason: string): OrderEmailSnapshot {
  const customer = order.customer || ({} as IOrder["customer"]);
  return {
    orderId: String(order._id),
    userId: order.userId ? String(order.userId) : null,
    orderNumber: order.orderNumber,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus || null,
    orderStatus: order.orderStatus || null,
    subtotal: order.subtotal ?? 0,
    shippingFee: order.shippingFee ?? 0,
    discount: order.discount ?? 0,
    promoCode: order.promoCode || "",
    total: order.total ?? 0,
    notes: order.notes,
    createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : null,
    customer: {
      fullName: customer.fullName || "Customer",
      email: customer.email,
      phone: customer.phone || "",
      address: customer.address || "",
      city: customer.city,
      district: customer.district || "",
      postalCode: customer.postalCode,
    },
    items: (order.items || []).map((it) => ({
      productId: it.productId,
      slug: it.slug,
      name: it.name,
      price: it.price,
      quantity: it.quantity,
      size: it.size,
      color: it.color,
      image: it.image,
    })),
    payment: {
      attemptId: String(attempt._id),
      tranId: attempt.tranId,
      valId: attempt.validationId || null,
      bankTranId: attempt.bankTransactionId || null,
      amount: attempt.gatewayAmount || attempt.expectedAmount || order.total,
      currency: attempt.currency || "BDT",
      paidAt: attempt.paidAt ? new Date(attempt.paidAt).toISOString() : null,
    },
    reviewReason: reason,
  };
}

export class FinalizePaymentService {
  public static async finalize(input: FinalizePaymentInput): Promise<FinalizePaymentResult> {
    const attempt = await PaymentAttemptRepository.findById(input.attemptId);
    if (!attempt) {
      return {
        ok: false,
        alreadySettled: false,
        attemptStatus: "unknown",
        orderStatus: "unknown",
        orderPaymentStatus: "unknown",
        orderNumber: "",
        requiresManualReview: false,
        error: "Payment attempt not found.",
      };
    }

    const { decision, normalized, reason, details } = input.verification;

    // A "VALID" result whose tran_id belongs to a different order says nothing about THIS attempt.
    // Anyone can replay a real val_id from their own order into someone else's callback/IPN, so
    // never let it move this attempt (or its order) anywhere. Record it and stop.
    if (decision === "review_required" && reason === "tran_id_mismatch") {
      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        tranId: attempt.tranId,
        eventType: "validation_failed",
        source: input.source,
        gatewayStatus: normalized.status,
        metadata: { reason, details, ignored: true },
        correlationId: input.correlationId,
      });
      return {
        ok: false,
        alreadySettled: false,
        attemptStatus: attempt.status,
        orderStatus: "unknown",
        orderPaymentStatus: "unknown",
        orderNumber: attempt.orderNumber,
        requiresManualReview: false,
        error: details || reason,
      };
    }

    // Only an explicit gateway high-risk flag may settle an order as "on-hold". Amount, currency
    // or other mismatches also arrive as "review_required" and must never settle anything.
    const isHighRisk = decision === "review_required" && reason === "high_risk_flagged";

    // 1. Success case
    if (decision === "succeeded" || isHighRisk) {
      // Idempotency: if this attempt is already settled successfully, return
      // without writing another confirmation or re-committing inventory.
      if (isSuccessfulStatus(attempt.status) && !isHighRisk) {
        // ...unless an earlier run marked the attempt succeeded and then failed to
        // settle the order (audit H-3): settle it now.
        const healed = await FinalizePaymentService.settleIfUnpaid(attempt, input.source, input.correlationId);
        return {
          ok: !healed.requiresManualReview,
          alreadySettled: !healed.repaired,
          attemptStatus: attempt.status,
          orderStatus: healed.order?.orderStatus || "confirmed",
          orderPaymentStatus: healed.order?.paymentStatus || "paid",
          orderNumber: attempt.orderNumber,
          requiresManualReview: healed.requiresManualReview,
          ...(healed.requiresManualReview
            ? { error: "Payment received for a closed order; manual review required." }
            : {}),
        };
      }

      const targetAttemptStatus = isHighRisk ? "review_required" : "succeeded";
      const reconStatus = isHighRisk ? "manual_review" : "resolved";

      const attemptUpdate = await PaymentAttemptRepository.atomicTransition({
        attemptId: attempt._id,
        targetStatus: targetAttemptStatus,
        customerActivity: input.source.includes("callback") ? "returned_success" : undefined,
        reconciliationStatus: reconStatus,
        validationId: normalized.valId,
        bankTransactionId: normalized.bankTranId,
        gatewayAmount: Number.isFinite(normalized.amount) ? normalized.amount : null,
        storeAmount: normalized.storeAmount ?? null,
        tranDate: normalized.tranDate ?? null,
        validatedOn: normalized.validatedOn ?? null,
        cardType: normalized.cardType,
        cardBrand: normalized.cardBrand,
        cardIssuer: normalized.cardIssuer ?? null,
        riskLevel: normalized.riskLevel,
        riskTitle: normalized.riskTitle,
        gatewayStatus: normalized.status,
        rawValidation: normalized.rawResponse,
        note: details || reason || null,
      });

      // The state machine refused the transition (attempt already failed/cancelled/expired/refunded).
      if (!attemptUpdate.success) {
        const currentStatus = normalizePaymentStatus(attempt.status);
        const refundedAlready = currentStatus === "refunded" || currentStatus === "partially_refunded";

        // A replayed success callback/IPN after a refund must not flip the order back to paid.
        if (refundedAlready) {
          const refundedOrder = await OrderPaymentRepository.findByOrderNumber(attempt.orderNumber);
          return {
            ok: true,
            alreadySettled: true,
            attemptStatus: attempt.status,
            orderStatus: refundedOrder?.orderStatus || "unknown",
            orderPaymentStatus: refundedOrder?.paymentStatus || "refunded",
            orderNumber: attempt.orderNumber,
            requiresManualReview: false,
          };
        }

        // Money arrived on an attempt we had already closed (e.g. paid in an old gateway tab).
        // Do not settle the order from here; flag it so an admin decides (accept or refund).
        await PaymentAttemptRepository.flagManualReview(
          attempt._id,
          `Verified payment received on a ${currentStatus} attempt; needs manual review.`
        );
        await PaymentEventRepository.recordEvent({
          attemptId: attempt._id,
          orderId: attempt.orderId,
          orderNumber: attempt.orderNumber,
          tranId: attempt.tranId,
          eventType: "payment_review_required",
          source: input.source,
          gatewayStatus: normalized.status,
          metadata: { reason: "paid_on_terminal_attempt", attemptStatus: currentStatus, valId: normalized.valId, amount: normalized.amount },
          correlationId: input.correlationId,
        });
        const terminalOrder = await OrderPaymentRepository.findByOrderNumber(attempt.orderNumber);
        if (terminalOrder) {
          void dispatchPaymentReviewAdminAlert(
            reviewSnapshot(terminalOrder, attempt, "paid_on_terminal_attempt"),
            "paid_on_terminal_attempt",
          ).catch(() => {});
        }
        return {
          ok: false,
          alreadySettled: false,
          attemptStatus: attempt.status,
          orderStatus: "unknown",
          orderPaymentStatus: "unknown",
          orderNumber: attempt.orderNumber,
          requiresManualReview: true,
          error: "Payment received on a closed attempt; manual review required.",
        };
      }

      // Settle the order and finalize inventory exactly once.
      const orderSettlement = await OrderPaymentRepository.settleOrderPayment({
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        amount: normalized.amount || attempt.expectedAmount || attempt.amount || 0,
        paymentId: attempt._id,
        valId: normalized.valId,
        isHighRisk,
        actor: input.source,
      });

      // The gateway took the money but the order was cancelled/failed (or its stock released) in
      // the meantime. Keep the order as it is and flag the payment for an admin to refund or accept.
      if (orderSettlement.orderClosed) {
        await PaymentAttemptRepository.flagManualReview(
          attempt._id,
          `Verified payment received but order is ${orderSettlement.order?.orderStatus || "closed"}; refund or reopen needed.`
        );
        await PaymentEventRepository.recordEvent({
          attemptId: attempt._id,
          orderId: attempt.orderId,
          orderNumber: attempt.orderNumber,
          tranId: attempt.tranId,
          eventType: "payment_review_required",
          source: input.source,
          gatewayStatus: normalized.status,
          metadata: { reason: "paid_on_closed_order", orderStatus: orderSettlement.order?.orderStatus, valId: normalized.valId, amount: normalized.amount },
          correlationId: input.correlationId,
        });
        if (orderSettlement.order) {
          void dispatchPaymentReviewAdminAlert(
            reviewSnapshot(orderSettlement.order, attempt, "paid_on_closed_order"),
            "paid_on_closed_order",
          ).catch(() => {});
        }
        return {
          ok: false,
          alreadySettled: false,
          attemptStatus: attemptUpdate.attempt?.status || targetAttemptStatus,
          orderStatus: orderSettlement.order?.orderStatus || "unknown",
          orderPaymentStatus: orderSettlement.order?.paymentStatus || "unknown",
          orderNumber: attempt.orderNumber,
          requiresManualReview: true,
          error: "Payment received for a closed order; manual review required.",
        };
      }

      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        tranId: attempt.tranId,
        eventType: isHighRisk ? "payment_review_required" : "payment_confirmed",
        source: input.source,
        gatewayStatus: normalized.status,
        metadata: {
          valId: normalized.valId,
          amount: normalized.amount,
          riskLevel: normalized.riskLevel,
          alreadySettled: orderSettlement.alreadySettled,
        },
        correlationId: input.correlationId,
      });

      if (!isHighRisk && orderSettlement.settled && orderSettlement.order) {
        await FinalizePaymentService.afterSettlement(attempt, orderSettlement.order, {
          valId: normalized.valId || null,
          bankTranId: normalized.bankTranId || null,
          cardType: normalized.cardType || null,
          cardBrand: normalized.cardBrand || null,
          cardIssuer: normalized.cardIssuer || null,
          amount: normalized.amount || attempt.expectedAmount || orderSettlement.order.total,
        });
      }

      return {
        ok: true,
        alreadySettled: orderSettlement.alreadySettled,
        attemptStatus: attemptUpdate.attempt?.status || targetAttemptStatus,
        orderStatus: orderSettlement.order?.orderStatus || "confirmed",
        orderPaymentStatus: orderSettlement.order?.paymentStatus || "paid",
        orderNumber: attempt.orderNumber,
        requiresManualReview: isHighRisk,
      };
    }

    // Success is terminal. A late failure/cancellation notification must never
    // downgrade a settled attempt or emit a misleading failure event.
    if (isSuccessfulStatus(attempt.status)) {
      const currentOrder = await OrderPaymentRepository.findByOrderNumber(attempt.orderNumber);
      return {
        ok: true,
        alreadySettled: true,
        attemptStatus: attempt.status,
        orderStatus: currentOrder?.orderStatus || "confirmed",
        orderPaymentStatus: currentOrder?.paymentStatus || "paid",
        orderNumber: attempt.orderNumber,
        requiresManualReview: false,
      };
    }

    // 2. Failure case
    if (decision === "failed") {
      await PaymentAttemptRepository.atomicTransition({
        attemptId: attempt._id,
        targetStatus: "failed",
        customerActivity: input.source.includes("callback") ? "returned_failed" : undefined,
        reconciliationStatus: "resolved",
        gatewayStatus: normalized.status,
        lastErrorCode: reason,
        lastErrorMessage: details || reason,
      });

      await OrderPaymentRepository.markOrderPaymentFailed({
        orderNumber: attempt.orderNumber,
        status: "failed",
        reason: details || reason,
        actor: input.source,
        holdForGrace: true,
      });

      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        tranId: attempt.tranId,
        eventType: "payment_failed",
        source: input.source,
        gatewayStatus: normalized.status,
        metadata: { reason, details },
        correlationId: input.correlationId,
      });

      return {
        ok: true,
        alreadySettled: false,
        attemptStatus: "failed",
        orderStatus: "pending", // held open for the grace period
        orderPaymentStatus: "failed",
        orderNumber: attempt.orderNumber,
        requiresManualReview: false,
      };
    }

    // 3. Cancellation case
    if (decision === "cancelled") {
      await PaymentAttemptRepository.atomicTransition({
        attemptId: attempt._id,
        targetStatus: "cancelled",
        customerActivity: input.source.includes("callback") ? "returned_cancelled" : undefined,
        reconciliationStatus: "resolved",
        gatewayStatus: normalized.status,
        lastErrorCode: "CUSTOMER_CANCELLED",
        lastErrorMessage: "Customer cancelled payment at gateway.",
      });

      await OrderPaymentRepository.markOrderPaymentFailed({
        orderNumber: attempt.orderNumber,
        status: "cancelled",
        reason: "Customer cancelled at gateway",
        actor: input.source,
        holdForGrace: true,
      });

      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        tranId: attempt.tranId,
        eventType: "customer_cancelled",
        source: input.source,
        gatewayStatus: normalized.status,
        correlationId: input.correlationId,
      });

      return {
        ok: true,
        alreadySettled: false,
        attemptStatus: "cancelled",
        orderStatus: "pending", // held open for the grace period
        orderPaymentStatus: "failed",
        orderNumber: attempt.orderNumber,
        requiresManualReview: false,
      };
    }

    // 4. Mismatch or unclear state -> manual review or schedule reconciliation.
    const targetStatus = decision === "review_required" ? "review_required" : "unknown";
    await PaymentAttemptRepository.atomicTransition({
      attemptId: attempt._id,
      targetStatus,
      reconciliationStatus: decision === "review_required" ? "manual_review" : "scheduled",
      gatewayStatus: normalized.status,
      lastErrorCode: reason,
      lastErrorMessage: details || reason,
    });

    await PaymentEventRepository.recordEvent({
      attemptId: attempt._id,
      orderId: attempt.orderId,
      orderNumber: attempt.orderNumber,
      tranId: attempt.tranId,
      eventType: decision === "review_required" ? "payment_review_required" : "validation_failed",
      source: input.source,
      gatewayStatus: normalized.status,
      metadata: { reason, details },
      correlationId: input.correlationId,
    });

    return {
      ok: false,
      alreadySettled: false,
      attemptStatus: targetStatus,
      orderStatus: "pending",
      orderPaymentStatus: "pending",
      orderNumber: attempt.orderNumber,
      requiresManualReview: decision === "review_required",
      error: details || reason,
    };
  }

  /**
   * Effects of a newly settled, non-high-risk payment: the Meta Purchase event
   * and the paid invoice email (outbox). Run once, when the order is settled.
   */
  public static async afterSettlement(
    attempt: IPaymentAttempt,
    order: IOrder,
    payment: {
      valId: string | null;
      bankTranId: string | null;
      cardType: string | null;
      cardBrand: string | null;
      cardIssuer: string | null;
      amount: number;
    }
  ): Promise<void> {
    await sendVerifiedPurchaseCapi(attempt.orderId);

    // Dispatch Official Paid Invoice Email via persistent EmailDelivery outbox.
    // Never mark invoiceSentAt prior to Resend confirmation, and never allow
    // PDF or email failure to roll back a canonically verified payment.
    try {
      await dispatchVerifiedPaidInvoiceEmails({
        orderId: String(order._id),
        userId: order.userId ? String(order.userId) : null,
        orderNumber: order.orderNumber,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus || "paid",
        orderStatus: order.orderStatus || "confirmed",
        paidAmount: order.paidAmount ?? order.total,
        expectedCodAmount: 0,
        subtotal: order.subtotal,
        shippingFee: order.shippingFee,
        discount: order.discount ?? 0,
        promoCode: order.promoCode || "",
        total: order.total,
        notes: order.notes,
        createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : null,
        paidAt: (order.paidAt || attempt.paidAt || new Date()).toISOString(),
        customer: {
          fullName: order.customer.fullName,
          email: order.customer.email,
          phone: order.customer.phone,
          address: order.customer.address,
          city: order.customer.city,
          district: order.customer.district,
          postalCode: order.customer.postalCode,
        },
        items: order.items.map((it) => ({
          productId: it.productId,
          slug: it.slug,
          name: it.name,
          price: it.price,
          quantity: it.quantity,
          size: it.size,
          color: it.color,
          image: it.image,
        })),
        payment: {
          attemptId: String(attempt._id),
          tranId: attempt.tranId,
          valId: payment.valId,
          bankTranId: payment.bankTranId,
          cardType: payment.cardType,
          cardBrand: payment.cardBrand,
          cardIssuer: payment.cardIssuer,
          amount: payment.amount,
          currency: attempt.currency || "BDT",
          paidAt: (attempt.paidAt || new Date()).toISOString(),
        },
      });
    } catch (err) {
      console.warn("Paid invoice outbox dispatch warning:", err);
    }
  }

  /**
   * Settles the order behind an attempt that already succeeded, when an earlier
   * run marked the attempt succeeded but failed before the order write (audit
   * H-3). Idempotent: settleOrderPayment only claims an unpaid, open order.
   * A paid order is left alone; a closed one is flagged for manual review.
   */
  public static async settleIfUnpaid(
    attempt: IPaymentAttempt,
    source: string,
    correlationId?: string
  ): Promise<{ repaired: boolean; requiresManualReview: boolean; order: IOrder | null }> {
    const current = await OrderPaymentRepository.findByOrderNumber(attempt.orderNumber);
    if (!current || current.paymentStatus === "paid") {
      return { repaired: false, requiresManualReview: false, order: current };
    }

    const settlement = await OrderPaymentRepository.settleOrderPayment({
      orderId: attempt.orderId,
      orderNumber: attempt.orderNumber,
      amount: attempt.gatewayAmount || attempt.expectedAmount || attempt.amount || 0,
      paymentId: attempt._id,
      valId: attempt.validationId,
      isHighRisk: false,
      actor: source,
    });

    if (settlement.orderClosed) {
      await PaymentAttemptRepository.flagManualReview(
        attempt._id,
        `Verified payment received but order is ${settlement.order?.orderStatus || "closed"}; refund or reopen needed.`
      );
      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        tranId: attempt.tranId,
        eventType: "payment_review_required",
        source,
        metadata: { reason: "paid_on_closed_order", orderStatus: settlement.order?.orderStatus, repair: true },
        correlationId,
      });
      if (settlement.order) {
        void dispatchPaymentReviewAdminAlert(
          reviewSnapshot(settlement.order, attempt, "paid_on_closed_order"),
          "paid_on_closed_order",
        ).catch(() => {});
      }
      return { repaired: false, requiresManualReview: true, order: settlement.order };
    }

    if (settlement.settled && settlement.order) {
      await PaymentEventRepository.recordEvent({
        attemptId: attempt._id,
        orderId: attempt.orderId,
        orderNumber: attempt.orderNumber,
        tranId: attempt.tranId,
        eventType: "payment_confirmed",
        source,
        metadata: { valId: attempt.validationId, amount: attempt.gatewayAmount, repair: true },
        correlationId,
      });
      await FinalizePaymentService.afterSettlement(attempt, settlement.order, {
        valId: attempt.validationId || null,
        bankTranId: attempt.bankTransactionId || null,
        cardType: attempt.cardType || null,
        cardBrand: attempt.cardBrand || null,
        cardIssuer: attempt.cardIssuer || null,
        amount: attempt.gatewayAmount || attempt.expectedAmount || settlement.order.total,
      });
      return { repaired: true, requiresManualReview: false, order: settlement.order };
    }

    return { repaired: false, requiresManualReview: false, order: settlement.order };
  }
}
