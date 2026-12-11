import test from "node:test";
import assert from "node:assert/strict";
import { paymentReferenceLines } from "../src/lib/payment-reference-display.ts";

const full = { tranId: "ANG-261211-0001-P1", valId: "VAL-1", bankTranId: "BANK-1" };

test("customer sees only Bank Txn ID", () => {
  assert.deepEqual(paymentReferenceLines(full), [{ label: "Bank Txn ID", value: "BANK-1" }]);
});

test("customer falls back to Payment Ref when the gateway sent no Bank Txn ID", () => {
  assert.deepEqual(paymentReferenceLines({ ...full, bankTranId: " " }, "customer"), [
    { label: "Payment Ref (Trx ID)", value: "ANG-261211-0001-P1" },
  ]);
});

test("admin sees every ID, in a fixed order", () => {
  assert.deepEqual(
    paymentReferenceLines(full, "admin").map((l) => l.label),
    ["Payment Ref (Trx ID)", "Validation ID", "Bank Txn ID"],
  );
});

test("no payment means no lines", () => {
  assert.deepEqual(paymentReferenceLines(null), []);
});
