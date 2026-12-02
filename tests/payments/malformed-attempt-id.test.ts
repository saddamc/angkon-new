import test from "node:test";
import assert from "node:assert/strict";
import { isValidObjectId } from "../../src/server/payments/utils/object-id.ts";
import { PaymentAttemptRepository } from "../../src/server/payments/repositories/payment-attempt.repository.ts";
import { ProcessSuccessService } from "../../src/server/payments/services/process-success.ts";
import { ProcessFailureService } from "../../src/server/payments/services/process-failure.ts";
import { ProcessCancellationService } from "../../src/server/payments/services/process-cancellation.ts";

test("objectId guard: rejects malformed IDs including 12-char non-hex strings", () => {
  assert.equal(isValidObjectId("abc"), false);
  assert.equal(isValidObjectId("payment-fail"), false);
  assert.equal(isValidObjectId(""), false);
  assert.equal(isValidObjectId(null), false);
  assert.equal(isValidObjectId({ bad: true }), false);
  assert.equal(isValidObjectId("507f1f77bcf86cd799439011"), true);
});

test("attempt repository: findById and atomicTransition return null/false instead of throwing CastError", async () => {
  const found = await PaymentAttemptRepository.findById("abc");
  assert.equal(found, null);

  const twelveChar = await PaymentAttemptRepository.findById("payment_1234");
  assert.equal(twelveChar, null);

  const transition = await PaymentAttemptRepository.atomicTransition({
    attemptId: "abc",
    targetStatus: "failed",
  });
  assert.deepEqual(transition, {
    success: false,
    attempt: null,
    wasAlreadyTerminal: false,
  });
});

test("payment callbacks: malformed attemptId falls through to tranId lookup and graceful redirect", async () => {
  const originalFindByTranId = PaymentAttemptRepository.findByTranId;
  const lookedUpTranIds: string[] = [];

  PaymentAttemptRepository.findByTranId = async (tranId: string) => {
    lookedUpTranIds.push(tranId);
    return null;
  };

  try {
    const successRes = await ProcessSuccessService.processCallback({
      attemptId: "abc",
      tranId: "PROBE_TRAN",
      valId: null,
      payload: { status: "VALID", tran_id: "PROBE_TRAN" },
    });
    assert.equal(successRes.ok, false);
    assert.equal(successRes.redirectUrl, "/checkout?error=payment_attempt_not_found");

    const failRes = await ProcessFailureService.processCallback({
      attemptId: "abc",
      tranId: "PROBE_FAIL",
      valId: null,
      payload: {},
    });
    assert.equal(failRes.redirectUrl, "/checkout?error=payment_failed");

    const cancelRes = await ProcessCancellationService.processCallback({
      attemptId: "abc",
      tranId: "PROBE_CANCEL",
      valId: null,
      payload: {},
    });
    assert.equal(cancelRes.redirectUrl, "/checkout?error=payment_cancelled");

    assert.deepEqual(lookedUpTranIds, ["PROBE_TRAN", "PROBE_FAIL", "PROBE_CANCEL"]);
  } finally {
    PaymentAttemptRepository.findByTranId = originalFindByTranId;
  }
});
