/**
 * Request bodies of POST /api/payments/sslcommerz/initiate,
 * POST /api/payments/[attemptId]/retry and POST /api/payments/[attemptId]/refund
 * (audit H-7). What the pages send today still works; wrong types and
 * oversized text are refused with 400 before any payment work. Models, the
 * rate-limit store and the payment services are stubbed; nothing contacts a
 * database or the gateway.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { User } from "../../src/models/User.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import { createAdminToken } from "../../src/server/auth/admin-auth.ts";
import { createPaymentStatusToken } from "../../src/server/payments/tokens/status-token.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";
import { InitiatePaymentService } from "../../src/server/payments/services/initiate-payment.ts";
import { RetryPaymentService } from "../../src/server/payments/services/retry-payment.ts";
import { ProcessRefundService } from "../../src/server/payments/services/process-refund.ts";
import * as initiateRoute from "../../src/app/api/payments/sslcommerz/initiate/route.ts";
import * as retryRoute from "../../src/app/api/payments/[attemptId]/retry/route.ts";
import * as refundRoute from "../../src/app/api/payments/[attemptId]/refund/route.ts";
import { OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

const ADMIN = "boss@angkon.test";

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "node-test", ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

const ctx = { params: Promise.resolve({ attemptId: OBJECT_ID }) };

async function json(res: Response) {
  return { status: res.status, data: await res.json() };
}

function stubStores(t: test.TestContext) {
  t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
    Promise.resolve({ count: 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 60_000) })) as never);
  t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never);
  t.mock.method(RateLimitBucket, "updateMany", (() => Promise.resolve({})) as never);
  t.mock.method(User, "findOne", (() => query({ role: "superadmin", isActive: true })) as never);
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
}

let restore: () => void;
beforeEach(() => {
  restore = useFakeConnection();
});
afterEach(() => restore());

describe("POST /api/payments/sslcommerz/initiate", () => {
  const URL = "http://localhost/api/payments/sslcommerz/initiate";

  test("a missing order number keeps the existing message", async (t) => {
    stubStores(t);
    const { status, data } = await json(await initiateRoute.POST(post(URL, {})));
    assert.equal(status, 400);
    assert.equal(data.error, "Order number is required.");
  });

  test("a non-text order number is refused like a missing one", async (t) => {
    stubStores(t);
    const { status, data } = await json(await initiateRoute.POST(post(URL, { orderNumber: { $ne: "" } })));
    assert.equal(status, 400);
    assert.equal(data.error, "Order number is required.");
  });

  test("an idempotency key that is not text is refused before any lookup", async (t) => {
    stubStores(t);
    const initiate = t.mock.method(InitiatePaymentService, "initiate", (() => Promise.resolve({})) as never);
    const { status, data } = await json(
      await initiateRoute.POST(post(URL, { orderNumber: "ANG-1001", idempotencyKey: { $ne: null } }))
    );
    assert.equal(status, 400);
    assert.equal(data.code, "VALIDATION_ERROR");
    assert.match(data.error, /idempotencyKey must be text/);
    assert.equal(initiate.mock.callCount(), 0);
  });

  test("an overlong order number is refused", async (t) => {
    stubStores(t);
    const { status, data } = await json(await initiateRoute.POST(post(URL, { orderNumber: "A".repeat(65) })));
    assert.equal(status, 400);
    assert.equal(data.code, "VALIDATION_ERROR");
  });

  test("what the pay-now button sends passes on to the sign-in check", async (t) => {
    stubStores(t);
    const { status, data } = await json(await initiateRoute.POST(post(URL, { orderNumber: "ANG-1001" })));
    assert.equal(status, 401);
    assert.equal(data.code, "AUTH_REQUIRED");
  });
});

describe("POST /api/payments/[attemptId]/retry", () => {
  const url = () => `http://localhost/api/payments/${OBJECT_ID}/retry?token=${encodeURIComponent(createPaymentStatusToken(OBJECT_ID))}`;

  function stubRetry(t: test.TestContext) {
    stubStores(t);
    t.mock.method(PaymentAttemptRepository, "findById", (() => Promise.resolve({ _id: OBJECT_ID })) as never);
    return t.mock.method(RetryPaymentService, "retry", (() =>
      Promise.resolve({ gatewayUrl: "https://sandbox.sslcommerz.com/x" })) as never);
  }

  test("the status page's empty body retries with no key", async (t) => {
    const retry = stubRetry(t);
    const { status, data } = await json(await retryRoute.POST(post(url(), undefined), ctx));
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(retry.mock.callCount(), 1);
    assert.equal((retry.mock.calls[0].arguments[0] as { idempotencyKey?: string }).idempotencyKey, undefined);
  });

  test("a text idempotency key is passed on trimmed", async (t) => {
    const retry = stubRetry(t);
    const { status } = await json(await retryRoute.POST(post(url(), { idempotencyKey: "  key-1  " }), ctx));
    assert.equal(status, 200);
    assert.equal((retry.mock.calls[0].arguments[0] as { idempotencyKey?: string }).idempotencyKey, "key-1");
  });

  test("an idempotency key that is not text is refused", async (t) => {
    const retry = stubRetry(t);
    const { status, data } = await json(await retryRoute.POST(post(url(), { idempotencyKey: ["a"] }), ctx));
    assert.equal(status, 400);
    assert.equal(data.code, "VALIDATION_ERROR");
    assert.equal(retry.mock.callCount(), 0);
  });
});

describe("POST /api/payments/[attemptId]/refund", () => {
  const URL = `http://localhost/api/payments/${OBJECT_ID}/refund`;
  const cookie = () => ({
    cookie: `nb_admin_token=${createAdminToken({ sub: ADMIN, name: "Boss", role: "superadmin" })}`,
  });

  function stubRefund(t: test.TestContext) {
    stubStores(t);
    return t.mock.method(ProcessRefundService, "initiateRefund", (() =>
      Promise.resolve({ status: "processing" })) as never);
  }

  test("the admin pages' body starts a refund", async (t) => {
    const refund = stubRefund(t);
    const { status, data } = await json(
      await refundRoute.POST(post(URL, { amount: 250, reason: " Damaged item " }, cookie()), ctx)
    );
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    const input = refund.mock.calls[0].arguments[0] as { amount: number; reason: string; requestedBy: string };
    assert.equal(input.amount, 250);
    assert.equal(input.reason, "Damaged item");
    assert.equal(input.requestedBy, ADMIN);
  });

  test("a numeric string amount still works", async (t) => {
    const refund = stubRefund(t);
    const { status } = await json(await refundRoute.POST(post(URL, { amount: "99.5", reason: "Late" }, cookie()), ctx));
    assert.equal(status, 200);
    assert.equal((refund.mock.calls[0].arguments[0] as { amount: number }).amount, 99.5);
  });

  for (const [label, body] of [
    ["a missing amount", { reason: "x" }],
    ["a zero amount", { amount: 0, reason: "x" }],
    ["a negative amount", { amount: -5, reason: "x" }],
    ["a text amount", { amount: "abc", reason: "x" }],
    ["true as the amount", { amount: true, reason: "x" }],
  ] as const) {
    test(`${label} keeps the amount message`, async (t) => {
      const refund = stubRefund(t);
      const { status, data } = await json(await refundRoute.POST(post(URL, body, cookie()), ctx));
      assert.equal(status, 400);
      assert.equal(data.error, "Valid refund amount is required.");
      assert.equal(refund.mock.callCount(), 0);
    });
  }

  test("a missing or non-text reason keeps the reason message", async (t) => {
    const refund = stubRefund(t);
    for (const reason of [undefined, "   ", 42]) {
      const { status, data } = await json(await refundRoute.POST(post(URL, { amount: 10, reason }, cookie()), ctx));
      assert.equal(status, 400);
      assert.equal(data.error, "Refund reason is required.");
    }
    assert.equal(refund.mock.callCount(), 0);
  });

  test("a reason over 500 characters is refused", async (t) => {
    const refund = stubRefund(t);
    const { status, data } = await json(
      await refundRoute.POST(post(URL, { amount: 10, reason: "r".repeat(501) }, cookie()), ctx)
    );
    assert.equal(status, 400);
    assert.equal(data.code, "VALIDATION_ERROR");
    assert.equal(refund.mock.callCount(), 0);
  });

  test("without an admin session the body is never read", async (t) => {
    const refund = stubRefund(t);
    const { status } = await json(await refundRoute.POST(post(URL, { amount: 10, reason: "x" }), ctx));
    assert.equal(status, 401);
    assert.equal(refund.mock.callCount(), 0);
  });
});
