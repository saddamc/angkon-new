/**
 * A validated payment counts only for the exact attempt it was made for
 * (audit M-1).
 *
 * The callback and IPN find the attempt from the `tran_id` in the request,
 * then ask the gateway about the `val_id` from the same request. The check
 * used to compare only the order number inside the gateway's `tran_id`, so a
 * `val_id` from attempt A could confirm attempt B of the same order, and a
 * `val_id` already used by one attempt could be presented again. Now the
 * gateway's `tran_id` must equal the attempt's, and a `val_id` already stored
 * on another attempt sends the payment to review.
 *
 * Nothing contacts a database or the gateway.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { VerifyPaymentService } from "../../src/server/payments/services/verify-payment.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";

const ORDER_NUMBER = "ANG-261204-0007";
const ATTEMPT_ID = "65a1b2c3d4e5f60718293a4c";

const attempt = (tranId = `${ORDER_NUMBER}-A2`) =>
  ({
    _id: ATTEMPT_ID,
    orderNumber: ORDER_NUMBER,
    tranId,
    expectedAmount: 1500,
    amount: 1500,
    currency: "BDT",
    environment: "live",
  }) as any;

const normalized = (tranId: string, extra: Record<string, unknown> = {}) =>
  ({
    status: "VALID",
    tranId,
    valId: "VAL-1",
    amount: 1500,
    currency: "BDT",
    riskLevel: "0",
    rawResponse: {},
    ...extra,
  }) as any;

describe("verifyResult with the attempt's tran_id", () => {
  test("the attempt's own tran_id succeeds", () => {
    const result = VerifyPaymentService.verifyResult({
      expectedOrderNumber: ORDER_NUMBER,
      expectedTranId: `${ORDER_NUMBER}-A2`,
      expectedAmount: 1500,
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A2`),
    });
    assert.equal(result.decision, "succeeded");
  });

  test("another attempt of the same order goes to review", () => {
    const result = VerifyPaymentService.verifyResult({
      expectedOrderNumber: ORDER_NUMBER,
      expectedTranId: `${ORDER_NUMBER}-A2`,
      expectedAmount: 1500,
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A1`),
    });
    assert.equal(result.isValid, false);
    assert.equal(result.decision, "review_required");
    assert.equal(result.reason, "tran_id_mismatch");
  });

  test("a val_id already used by another attempt goes to review", () => {
    const result = VerifyPaymentService.verifyResult({
      expectedOrderNumber: ORDER_NUMBER,
      expectedTranId: `${ORDER_NUMBER}-A2`,
      expectedAmount: 1500,
      isProduction: false,
      valIdUsedByOtherAttempt: true,
      normalized: normalized(`${ORDER_NUMBER}-A2`),
    });
    assert.equal(result.isValid, false);
    assert.equal(result.decision, "review_required");
    assert.equal(result.reason, "val_id_reused");
  });
});

describe("verifyForAttempt", () => {
  test("looks up the val_id on other attempts and binds the tran_id", async (t) => {
    const lookup = t.mock.method(PaymentAttemptRepository, "findOtherByValId", (() => Promise.resolve(null)) as never);
    const result = await VerifyPaymentService.verifyForAttempt({
      attempt: attempt(),
      valId: "VAL-1",
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A2`),
    });
    assert.equal(result.decision, "succeeded");
    assert.deepEqual(lookup.mock.calls[0].arguments, ["VAL-1", ATTEMPT_ID]);
  });

  test("a val_id stored on another attempt is refused", async (t) => {
    t.mock.method(PaymentAttemptRepository, "findOtherByValId", (() =>
      Promise.resolve({ _id: "65a1b2c3d4e5f60718293a4d" })) as never);
    const result = await VerifyPaymentService.verifyForAttempt({
      attempt: attempt(),
      valId: "VAL-1",
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A2`),
    });
    assert.equal(result.reason, "val_id_reused");
  });

  test("attempt A's val_id presented for attempt B is refused", async (t) => {
    t.mock.method(PaymentAttemptRepository, "findOtherByValId", (() => Promise.resolve(null)) as never);
    const result = await VerifyPaymentService.verifyForAttempt({
      attempt: attempt(`${ORDER_NUMBER}-A2`),
      valId: "VAL-1",
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A1`),
    });
    assert.equal(result.reason, "tran_id_mismatch");
  });

  test("a legacy row without expectedAmount is checked against its amount", async (t) => {
    t.mock.method(PaymentAttemptRepository, "findOtherByValId", (() => Promise.resolve(null)) as never);
    const legacy = { ...attempt(), expectedAmount: undefined, amount: 900 };
    const ok = await VerifyPaymentService.verifyForAttempt({
      attempt: legacy,
      valId: "VAL-1",
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A2`, { amount: 900 }),
    });
    assert.equal(ok.decision, "succeeded");
    const wrong = await VerifyPaymentService.verifyForAttempt({
      attempt: legacy,
      valId: "VAL-1",
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A2`, { amount: 1500 }),
    });
    assert.equal(wrong.reason, "amount_mismatch");
  });

  test("the gateway's val_id is used when the request had none (reconciler)", async (t) => {
    const lookup = t.mock.method(PaymentAttemptRepository, "findOtherByValId", (() => Promise.resolve(null)) as never);
    await VerifyPaymentService.verifyForAttempt({
      attempt: attempt(),
      isProduction: false,
      normalized: normalized(`${ORDER_NUMBER}-A2`, { valId: "VAL-9" }),
    });
    assert.equal(lookup.mock.calls[0].arguments[0], "VAL-9");
  });
});
