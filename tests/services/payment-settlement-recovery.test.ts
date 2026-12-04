/**
 * A verified payment whose order update failed is settled on the next
 * notification (audit H-3).
 *
 * FinalizePaymentService marks the attempt "succeeded" and then settles the
 * order in a separate write. If that second write fails, the callback, IPN
 * retry and reconciler used to see "attempt already succeeded" and stop, leaving
 * money captured and the order unpaid forever. Each of those paths now settles
 * the order (idempotently) when the attempt succeeded but the order is not paid.
 *
 * Repositories and the post-settlement side effects are replaced with
 * `t.mock.method`; nothing contacts a database or the gateway.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { FinalizePaymentService } from "../../src/server/payments/services/finalize-payment.ts";
import { ProcessIpnService } from "../../src/server/payments/services/process-ipn.ts";
import { ReconcilePaymentService } from "../../src/server/payments/services/reconcile-payment.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";
import { OrderPaymentRepository } from "../../src/server/payments/repositories/order-payment.repository.ts";
import { PaymentEventRepository } from "../../src/server/payments/repositories/payment-event.repository.ts";
import { PaymentWebhookRepository } from "../../src/server/payments/repositories/payment-webhook.repository.ts";

const ORDER_ID = "65a1b2c3d4e5f60718293a4b";
const ATTEMPT_ID = "65a1b2c3d4e5f60718293a4c";
const ORDER_NUMBER = "ANG-261204-0007";

type Mockable = { mock: { method: Function } };

function attempt(status: string, extra: Record<string, unknown> = {}) {
  return {
    _id: ATTEMPT_ID,
    orderId: ORDER_ID,
    orderNumber: ORDER_NUMBER,
    tranId: `${ORDER_NUMBER}-A1`,
    status,
    expectedAmount: 1500,
    amount: 1500,
    gatewayAmount: 1500,
    currency: "BDT",
    validationId: "VAL-123",
    reconciliationStatus: "resolved",
    ...extra,
  } as any;
}

function order(paymentStatus: string, orderStatus = "pending") {
  return {
    _id: ORDER_ID,
    orderNumber: ORDER_NUMBER,
    paymentStatus,
    orderStatus,
    total: 1500,
  } as any;
}

const VERIFIED = {
  decision: "succeeded",
  reason: null,
  details: null,
  normalized: {
    status: "VALID",
    valId: "VAL-123",
    bankTranId: "BANK-1",
    amount: 1500,
    rawResponse: {},
  },
} as any;

/** Stubs shared by every test; returns the call trackers. */
function stubPaymentWorld(
  t: Mockable,
  opts: {
    attempt: any;
    order: any;
    settle?: () => Promise<any>;
  }
) {
  const settle = t.mock.method(
    OrderPaymentRepository,
    "settleOrderPayment",
    opts.settle ??
      (async () => ({ settled: true, alreadySettled: false, order: { ...opts.order, paymentStatus: "paid", orderStatus: "confirmed" } }))
  );
  t.mock.method(PaymentAttemptRepository, "findById", async () => opts.attempt);
  t.mock.method(PaymentAttemptRepository, "findByTranId", async () => opts.attempt);
  t.mock.method(OrderPaymentRepository, "findByOrderNumber", async () => opts.order);
  const flag = t.mock.method(PaymentAttemptRepository, "flagManualReview", async () => undefined);
  const events = t.mock.method(PaymentEventRepository, "recordEvent", async () => undefined);
  const after = t.mock.method(FinalizePaymentService, "afterSettlement", async () => undefined);
  const transition = t.mock.method(PaymentAttemptRepository, "atomicTransition", async () => ({
    success: true,
    attempt: { ...opts.attempt, status: "succeeded" },
  }));
  return { settle, flag, events, after, transition };
}

describe("verified payment with an unsettled order (H-3)", () => {
  test("finalize settles the order when the attempt already succeeded but the order is unpaid", async (t) => {
    const s = stubPaymentWorld(t, { attempt: attempt("succeeded"), order: order("pending") });
    const result = await FinalizePaymentService.finalize({
      attemptId: ATTEMPT_ID,
      verification: VERIFIED,
      source: "sslcommerz_ipn",
    } as any);

    assert.equal(s.settle.mock.callCount(), 1);
    const args = s.settle.mock.calls[0].arguments[0];
    assert.equal(String(args.orderId), ORDER_ID);
    assert.equal(args.amount, 1500);
    assert.equal(String(args.paymentId), ATTEMPT_ID);
    assert.equal(s.after.mock.callCount(), 1, "confirmation side effects run once the order is settled");
    assert.equal(result.ok, true);
    assert.equal(result.orderPaymentStatus, "paid");
  });

  test("finalize does nothing more when the attempt succeeded and the order is already paid", async (t) => {
    const s = stubPaymentWorld(t, { attempt: attempt("succeeded"), order: order("paid", "confirmed") });
    const result = await FinalizePaymentService.finalize({
      attemptId: ATTEMPT_ID,
      verification: VERIFIED,
      source: "sslcommerz_ipn",
    } as any);
    assert.equal(s.settle.mock.callCount(), 0);
    assert.equal(s.after.mock.callCount(), 0);
    assert.equal(result.alreadySettled, true);
  });

  test("a closed order is flagged for manual review instead of being paid", async (t) => {
    const s = stubPaymentWorld(t, {
      attempt: attempt("succeeded"),
      order: order("failed", "cancelled"),
      settle: async () => ({ settled: false, alreadySettled: false, orderClosed: true, order: order("failed", "cancelled") }),
    });
    const result = await FinalizePaymentService.finalize({
      attemptId: ATTEMPT_ID,
      verification: VERIFIED,
      source: "sslcommerz_ipn",
    } as any);
    assert.equal(s.flag.mock.callCount(), 1);
    assert.equal(s.after.mock.callCount(), 0);
    assert.equal(result.requiresManualReview, true);
  });

  test("the failure scenario: settlement throws once, the retry settles the order", async (t) => {
    const current = attempt("initiated");
    let settleCalls = 0;
    const s = stubPaymentWorld(t, {
      attempt: current,
      order: order("pending"),
      settle: async () => {
        settleCalls += 1;
        if (settleCalls === 1) throw new Error("MongoNetworkError: connection reset");
        return { settled: true, alreadySettled: false, order: order("paid", "confirmed") };
      },
    });

    await assert.rejects(
      FinalizePaymentService.finalize({ attemptId: ATTEMPT_ID, verification: VERIFIED, source: "sslcommerz_ipn" } as any)
    );
    // The attempt write went through before the order write failed.
    assert.equal(s.transition.mock.callCount(), 1);
    current.status = "succeeded";

    const retry = await FinalizePaymentService.finalize({
      attemptId: ATTEMPT_ID,
      verification: VERIFIED,
      source: "sslcommerz_ipn",
    } as any);
    assert.equal(settleCalls, 2);
    assert.equal(retry.ok, true);
    assert.equal(retry.orderPaymentStatus, "paid");
    assert.equal(s.after.mock.callCount(), 1);
  });

  test("a retried IPN for a succeeded attempt settles an unpaid order", async (t) => {
    const s = stubPaymentWorld(t, { attempt: attempt("succeeded"), order: order("pending") });
    const inbox = { _id: "inbox-1", attemptId: ATTEMPT_ID, processingStatus: "failed", save: async () => undefined };
    t.mock.method(PaymentWebhookRepository, "recordInboundWebhook", async () => ({ isDuplicate: true, inboxDoc: inbox }));
    const processed = t.mock.method(PaymentWebhookRepository, "markProcessed", async () => undefined);

    const result = await ProcessIpnService.processWebhook({
      tran_id: `${ORDER_NUMBER}-A1`,
      val_id: "VAL-123",
      status: "VALID",
      amount: "1500.00",
    });

    assert.equal(result.ok, true);
    assert.equal(s.settle.mock.callCount(), 1);
    assert.equal(s.after.mock.callCount(), 1);
    assert.equal(processed.mock.calls.at(-1)?.arguments[1], "processed");
  });

  test("the reconciler settles an unpaid order behind a succeeded attempt", async (t) => {
    const s = stubPaymentWorld(t, { attempt: attempt("succeeded"), order: order("pending") });
    const result = await ReconcilePaymentService.reconcile(attempt("succeeded"));
    assert.equal(result.ok, true);
    assert.equal(s.settle.mock.callCount(), 1);
    assert.equal(s.after.mock.callCount(), 1);
  });

  test("the reconciler leaves a paid order alone", async (t) => {
    const s = stubPaymentWorld(t, { attempt: attempt("succeeded"), order: order("paid", "confirmed") });
    await ReconcilePaymentService.reconcile(attempt("succeeded"));
    assert.equal(s.settle.mock.callCount(), 0);
  });
});
