/**
 * Timeout semantics: expiring a session-less attempt marks the ATTEMPT expired
 * but retains the order (no immediate fail / stock release). The grace job owns
 * the eventual cancellation.
 */
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ExpirePaymentAttemptsService } from "../../src/server/payments/services/expire-payment-attempts.ts";
import { PaymentAttempt } from "../../src/models/PaymentAttempt.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";
import { OrderPaymentRepository } from "../../src/server/payments/repositories/order-payment.repository.ts";
import { PaymentEventRepository } from "../../src/server/payments/repositories/payment-event.repository.ts";
import { useFakeConnection } from "../services/helpers/fake-db.ts";

let restoreConnection: () => void;
beforeEach(() => {
  restoreConnection = useFakeConnection();
});
afterEach(() => restoreConnection());

test("expiry expires the attempt and retains the order for the grace window", async (t) => {
  const stale = {
    _id: "65a1b2c3d4e5f60718293a4c",
    orderId: "65a1b2c3d4e5f60718293a4b",
    orderNumber: "ANG-261211-0002",
    tranId: "ANG-261211-0002-P1",
    status: "initiating",
    gatewayPageUrl: null,
    initiatedAt: new Date(Date.now() - 10 * 60 * 60 * 1000),
  } as any;

  t.mock.method(PaymentAttempt, "find", (() => ({ limit: async () => [stale] })) as never);
  const transition = t.mock.method(PaymentAttemptRepository, "atomicTransition", (async () => ({
    success: true,
    attempt: { ...stale, status: "expired" },
  })) as never);
  const mark = t.mock.method(OrderPaymentRepository, "markOrderPaymentFailed", (async () => undefined) as never);
  const events = t.mock.method(PaymentEventRepository, "recordEvent", (async () => undefined) as never);

  const result = await ExpirePaymentAttemptsService.expireStaleAttempts(10);

  assert.equal(result.expiredCount, 1);
  assert.equal(transition.mock.callCount(), 1);
  assert.equal(transition.mock.calls[0].arguments[0].targetStatus, "expired");
  assert.equal(mark.mock.callCount(), 0, "order must NOT be failed/released at expiry time");
  assert.equal(events.mock.callCount(), 1);
  assert.equal(events.mock.calls[0].arguments[0].eventType, "session_expired");
});
