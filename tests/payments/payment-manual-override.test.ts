/**
 * Secure override: manually marking an UNPAID ONLINE order as paid bypasses
 * gateway verification, so it requires overrideUnpaidOnline=true plus a
 * transaction reference and a reason, and is audited. COD advances are unaffected.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { Payment } from "../../src/models/Payment.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { recordManualOrderPayment } from "../../src/server/orders/services/order-manual-payment.service.ts";
import { ACTOR, OBJECT_ID, query, useFakeConnection } from "../services/helpers/fake-db.ts";

function unpaidOrder(method: string, extra: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = {
    _id: OBJECT_ID,
    orderNumber: "AGK-5001",
    total: 3000,
    paidAmount: 0,
    paymentMethod: method,
    paymentStatus: "pending",
    orderStatus: "confirmed",
    codSettlementStatus: method === "cod" ? "expected" : "none",
    ...extra,
  };
  return { ...data, toObject: () => ({ ...data }) };
}

describe("manual paid override for unpaid online orders", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function stub(t: test.TestContext, order: Record<string, any>) {
    t.mock.method(Order, "findOne", (() => Promise.resolve(order)) as never);
    const paymentCreate = t.mock.method(Payment, "create", (() => Promise.resolve({ _id: "pay-1" })) as never);
    t.mock.method(Order, "findOneAndUpdate", ((_f: unknown, change: any) =>
      query({ ...order.toObject(), ...change.$set })) as never);
    t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    return { paymentCreate, audit };
  }

  test("rejects a full manual payment on an unpaid online order without an override", async (t) => {
    const { paymentCreate } = stub(t, unpaidOrder("sslcommerz"));
    const result = await recordManualOrderPayment("AGK-5001", { amount: 3000 }, ACTOR);
    assert.equal(result.status, 400);
    assert.equal(result.data.code, "OVERRIDE_REQUIRED");
    assert.equal(paymentCreate.mock.callCount(), 0);
  });

  test("rejects an override that lacks a reference or reason", async (t) => {
    const { paymentCreate } = stub(t, unpaidOrder("sslcommerz"));
    const result = await recordManualOrderPayment(
      "AGK-5001",
      { amount: 3000, overrideUnpaidOnline: true, reference: "BANK-1" },
      ACTOR,
    );
    assert.equal(result.status, 400);
    assert.equal(paymentCreate.mock.callCount(), 0);
  });

  test("accepts a fully-referenced, reasoned override and audits it", async (t) => {
    const { paymentCreate, audit } = stub(t, unpaidOrder("sslcommerz"));
    const result = await recordManualOrderPayment(
      "AGK-5001",
      { amount: 3000, overrideUnpaidOnline: true, reference: "BANK-1", reason: "Bank transfer confirmed" },
      ACTOR,
    );
    assert.equal(result.status, 200);
    assert.equal(result.data.paymentStatus, "paid");
    assert.equal(paymentCreate.mock.callCount(), 1);
    const entry = audit.mock.calls[0].arguments[0];
    assert.equal(entry.after.overrideUnpaidOnline, true);
    assert.equal(entry.after.reference, "BANK-1");
  });

  test("COD advances need no override", async (t) => {
    const { paymentCreate } = stub(t, unpaidOrder("cod"));
    const result = await recordManualOrderPayment("AGK-5001", { amount: 3000 }, ACTOR);
    assert.equal(result.status, 200);
    assert.equal(result.data.paymentStatus, "paid");
    assert.equal(paymentCreate.mock.callCount(), 1);
  });
});
