/**
 * A double-submitted gateway refund is sent once (audit M-6).
 *
 * The refund route never passed an idempotency key, so a double click on a
 * partial refund issued two refunds (the balance check stops only an
 * over-refund). Now:
 * - the route passes the `Idempotency-Key` header (or body `idempotencyKey`);
 * - two requests racing with one key return the same refund instead of a 500;
 * - without a key, the same refund (payment, amount, reason) submitted again
 *   within 2 minutes returns the first one instead of creating another.
 *
 * Repositories and models are stubbed; nothing contacts a database or the
 * gateway.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { User } from "../../src/models/User.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import { Payment } from "../../src/models/Payment.ts";
import { PaymentRefund } from "../../src/models/PaymentRefund.ts";
import { createAdminToken } from "../../src/server/auth/admin-auth.ts";
import { ProcessRefundService } from "../../src/server/payments/services/process-refund.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";
import { PaymentRefundRepository } from "../../src/server/payments/repositories/payment-refund.repository.ts";
import * as refundRoute from "../../src/app/api/payments/[attemptId]/refund/route.ts";
import { OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

const ATTEMPT = {
  _id: OBJECT_ID,
  orderId: "65a1b2c3d4e5f60718293a4c",
  orderNumber: "ANG-1001",
  tranId: "ANG-1001-A1",
  status: "succeeded",
  bankTranId: "BANK-1",
  valId: "VAL-1",
  expectedAmount: 1000,
  currency: "BDT",
} as any;

const INPUT = { attemptId: OBJECT_ID, amount: 200, reason: "Damaged item", requestedBy: "boss@angkon.test" };

let restore: () => void;
beforeEach(() => {
  restore = useFakeConnection();
});
afterEach(() => restore());

function stubService(t: test.TestContext) {
  t.mock.method(PaymentAttemptRepository, "findById", (() => Promise.resolve(ATTEMPT)) as never);
  t.mock.method(PaymentRefundRepository, "getTotalRefundedForPayment", (() => Promise.resolve(0)) as never);
  t.mock.method(Payment, "aggregate", (() => Promise.resolve([{ _id: OBJECT_ID, expectedAmount: 1000, status: "succeeded" }])) as never);
  t.mock.method(PaymentRefund, "find", (() => query([])) as never);
}

describe("ProcessRefundService.initiateRefund", () => {
  test("the same refund submitted again within 2 minutes returns the first one", async (t) => {
    stubService(t);
    const recent = t.mock.method(PaymentRefundRepository, "findRecentDuplicate", (() =>
      Promise.resolve({ refundId: "REF-1", status: "processing", refundRefId: "R1" })) as never);
    const create = t.mock.method(PaymentRefundRepository, "createRefund", (() => Promise.reject(new Error("must not create"))) as never);
    const result = await ProcessRefundService.initiateRefund(INPUT);
    assert.deepEqual(
      { refundId: result.refundId, status: result.status, idempotent: (result as any).idempotent },
      { refundId: "REF-1", status: "processing", idempotent: true }
    );
    assert.equal(create.mock.callCount(), 0);
    const [paymentId, amount, reason, since] = recent.mock.calls[0].arguments as [unknown, number, string, Date];
    assert.equal(String(paymentId), OBJECT_ID);
    assert.equal(amount, 200);
    assert.equal(reason, "Damaged item");
    assert.ok(Date.now() - since.getTime() >= 119_000 && Date.now() - since.getTime() <= 121_000);
  });

  test("two requests racing with one key return the same refund instead of failing", async (t) => {
    stubService(t);
    t.mock.method(PaymentRefundRepository, "findRecentDuplicate", (() => Promise.resolve(null)) as never);
    let lookups = 0;
    t.mock.method(PaymentRefundRepository, "findByIdempotencyKey", (() => {
      lookups += 1;
      // First lookup: nothing yet. After the unique-index conflict: the winner's row.
      return Promise.resolve(lookups === 1 ? null : { refundId: "REF-WIN", status: "initiated", refundRefId: null });
    }) as never);
    t.mock.method(PaymentRefundRepository, "createRefund", (() =>
      Promise.reject(Object.assign(new Error("E11000 duplicate key"), { code: 11000 }))) as never);
    const result = await ProcessRefundService.initiateRefund({ ...INPUT, idempotencyKey: "key-1" });
    assert.equal(result.refundId, "REF-WIN");
    assert.equal((result as any).idempotent, true);
  });
});

describe("POST /api/payments/[attemptId]/refund", () => {
  const cookie = `nb_admin_token=${createAdminToken({ sub: "boss@angkon.test", name: "Boss", role: "superadmin" })}`;
  const ctx = { params: Promise.resolve({ attemptId: OBJECT_ID }) };

  function post(body: unknown, headers: Record<string, string> = {}) {
    return new NextRequest(`http://localhost/api/payments/${OBJECT_ID}/refund`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "user-agent": "node-test", ...headers },
      body: JSON.stringify(body),
    });
  }

  function stubRoute(t: test.TestContext) {
    t.mock.method(User, "findOne", (() => query({ role: "superadmin", isActive: true })) as never);
    t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
      Promise.resolve({ count: 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 60_000) })) as never);
    t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never);
    return t.mock.method(ProcessRefundService, "initiateRefund", (() => Promise.resolve({ ok: true, status: "processing" })) as never);
  }

  test("the Idempotency-Key header is passed to the service", async (t) => {
    const refund = stubRoute(t);
    const res = await refundRoute.POST(post({ amount: 200, reason: "x" }, { "idempotency-key": " click-1 " }), ctx);
    assert.equal(res.status, 200);
    assert.equal((refund.mock.calls[0].arguments[0] as any).idempotencyKey, "click-1");
  });

  test("a body idempotencyKey works too, and none is passed when absent", async (t) => {
    const refund = stubRoute(t);
    await refundRoute.POST(post({ amount: 200, reason: "x", idempotencyKey: "click-2" }), ctx);
    await refundRoute.POST(post({ amount: 200, reason: "x" }), ctx);
    assert.equal((refund.mock.calls[0].arguments[0] as any).idempotencyKey, "click-2");
    assert.equal((refund.mock.calls[1].arguments[0] as any).idempotencyKey, undefined);
  });

  test("an overlong key is refused", async (t) => {
    const refund = stubRoute(t);
    const res = await refundRoute.POST(post({ amount: 200, reason: "x" }, { "idempotency-key": "k".repeat(129) }), ctx);
    assert.equal(res.status, 400);
    assert.equal(refund.mock.callCount(), 0);
  });
});
