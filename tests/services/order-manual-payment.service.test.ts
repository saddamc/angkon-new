import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { Payment } from "../../src/models/Payment.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { ProcessRefundService } from "../../src/server/payments/services/process-refund.ts";
import { recordManualOrderPayment } from "../../src/server/orders/services/order-manual-payment.service.ts";
import { ACTOR, OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

/** An unpaid COD order worth 3,000, shaped like a Mongoose document. */
function unpaidCodOrder(extra: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = {
    _id: OBJECT_ID,
    orderNumber: "AGK-4001",
    total: 3000,
    paidAmount: 0,
    paymentMethod: "cod",
    paymentStatus: "pending",
    orderStatus: "confirmed",
    codSettlementStatus: "expected",
    ...extra,
  };
  return { ...data, toObject: () => ({ ...data }) };
}

describe("recordManualOrderPayment", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function stub(t: test.TestContext, order: Record<string, any> | null) {
    t.mock.method(Order, "findOne", (() => Promise.resolve(order)) as never);
    const paymentCreate = t.mock.method(Payment, "create", (() => Promise.resolve({ _id: "pay-1" })) as never);
    const orderUpdate = t.mock.method(Order, "findOneAndUpdate", ((_f: unknown, change: any) =>
      query(order ? { ...order.toObject(), ...change.$set } : null)) as never);
    const stockCommit = t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    const findById = t.mock.method(Order, "findById", (() =>
      query(order ? { ...order.toObject(), paymentStatus: "partially_refunded" } : null)) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    const refund = t.mock.method(ProcessRefundService, "recordManualRefund", (async () =>
      ({ ok: true, refundId: "ref-1" })) as never);
    return { paymentCreate, orderUpdate, stockCommit, findById, audit, refund };
  }

  test("returns 404 when the order does not exist", async (t) => {
    stub(t, null);
    const result = await recordManualOrderPayment("AGK-404", { amount: 100 }, ACTOR);
    assert.equal(result.status, 404);
    assert.deepEqual(result.data, { error: "Order not found" });
  });

  test("rejects a missing, zero, negative or non-numeric amount", async (t) => {
    const { paymentCreate, refund } = stub(t, unpaidCodOrder());
    for (const amount of [undefined, 0, -10, "abc", Infinity]) {
      for (const action of ["advance", "refund"]) {
        const result = await recordManualOrderPayment("AGK-4001", { action, amount, reference: "TX1" }, ACTOR);
        assert.equal(result.status, 400);
        assert.deepEqual(result.data, { error: "Amount must be greater than zero." });
      }
    }
    assert.equal(paymentCreate.mock.callCount(), 0);
    assert.equal(refund.mock.callCount(), 0);
  });

  describe("advance payment", () => {
    test("a partial payment records a manual Payment and lowers the COD balance", async (t) => {
      const { paymentCreate, orderUpdate, stockCommit, audit } = stub(t, unpaidCodOrder());

      const result = await recordManualOrderPayment(
        "AGK-4001",
        { amount: 1000, method: " bkash ", reference: " TRX-9 ", note: " Paid by bKash " },
        ACTOR
      );

      assert.equal(result.status, 200);
      assert.equal(result.data.ok, true);
      assert.equal(result.data.paymentId, "pay-1");
      assert.equal(result.data.paymentStatus, "partially_paid");
      assert.equal(result.data.financials.advancePaidAmount, 1000);
      assert.equal(result.data.financials.outstandingAmount, 2000);

      const payment = paymentCreate.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(payment.provider, "manual");
      assert.equal(payment.status, "paid");
      assert.equal(payment.amount, 1000);
      assert.equal(payment.currency, "BDT");
      assert.match(payment.tranId, /^MAN-AGK-4001-[0-9A-F]{8}$/);
      assert.equal(payment.bankTranId, "TRX-9");
      assert.equal(payment.cardType, "BKASH");
      assert.equal(payment.recordedBy, ACTOR.user);
      assert.equal(payment.note, "Paid by bKash");

      const [filter, change] = orderUpdate.mock.calls[0].arguments as [unknown, any];
      assert.deepEqual(filter, { _id: OBJECT_ID });
      assert.deepEqual(change.$set, { paymentStatus: "partially_paid", paidAmount: 1000, expectedCodAmount: 2000 });
      assert.equal(stockCommit.mock.callCount(), 0, "stock is committed only when fully paid");

      const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(entry.action, "order.payment.manual_advance");
      assert.deepEqual(entry.before, { paymentStatus: "pending", paidAmount: 0, expectedCodAmount: 3000 });
      assert.deepEqual(entry.after, {
        paymentStatus: "partially_paid",
        paidAmount: 1000,
        expectedCodAmount: 2000,
        method: "bkash",
        reference: "TRX-9",
      });
    });

    test("paying the rest marks the order paid, caps the amount at the total and commits stock", async (t) => {
      const { paymentCreate, orderUpdate, stockCommit } = stub(t, unpaidCodOrder({ paidAmount: 1000, paymentStatus: "partially_paid" }));

      const result = await recordManualOrderPayment("AGK-4001", { amount: 5000 }, ACTOR);

      assert.equal(result.data.paymentStatus, "paid");
      assert.equal((paymentCreate.mock.calls[0].arguments[0] as any).amount, 5000, "the Payment keeps the amount entered");
      assert.equal((paymentCreate.mock.calls[0].arguments[0] as any).cardType, "MANUAL");
      assert.equal((paymentCreate.mock.calls[0].arguments[0] as any).note, "Advance/manual payment via manual");
      const change = orderUpdate.mock.calls[0].arguments[1] as any;
      assert.equal(change.$set.paidAmount, 3000);
      assert.equal(change.$set.paymentStatus, "paid");
      assert.equal(change.$set.expectedCodAmount, 0);
      assert.equal(change.$set.codSettlementStatus, "none");
      assert.ok(change.$set.paidAt instanceof Date);

      assert.equal(stockCommit.mock.callCount(), 1);
      const [stockFilter] = stockCommit.mock.calls[0].arguments as [any];
      assert.equal(stockFilter._id, OBJECT_ID);
      assert.ok("stockReservedAt" in stockFilter);
    });

    test("an existing paidAt is kept", async (t) => {
      const paidAt = new Date("2026-01-01T00:00:00Z");
      const { orderUpdate } = stub(t, unpaidCodOrder({ paidAt }));
      await recordManualOrderPayment("AGK-4001", { amount: 3000 }, ACTOR);
      assert.equal((orderUpdate.mock.calls[0].arguments[1] as any).$set.paidAt, paidAt);
    });

    test("an audit log failure does not fail the payment", async (t) => {
      stub(t, unpaidCodOrder());
      t.mock.method(AdminAuditLog, "create", (() => Promise.reject(new Error("audit down"))) as never);
      t.mock.method(console, "warn", () => {});
      const result = await recordManualOrderPayment("AGK-4001", { amount: 100 }, ACTOR);
      assert.equal(result.status, 200);
    });
  });

  describe("manual refund", () => {
    test("requires a transaction reference", async (t) => {
      const { refund } = stub(t, unpaidCodOrder({ paymentStatus: "paid", paidAmount: 3000 }));
      const result = await recordManualOrderPayment("AGK-4001", { action: "refund", amount: 500 }, ACTOR);
      assert.equal(result.status, 400);
      assert.deepEqual(result.data, { error: "Transaction / reference ID is required for manual refunds." });
      assert.equal(refund.mock.callCount(), 0);
    });

    test("passes the refund to ProcessRefundService and returns the recalculated financials", async (t) => {
      const { refund, paymentCreate } = stub(t, unpaidCodOrder({ paymentStatus: "paid", paidAmount: 3000 }));

      const result = await recordManualOrderPayment(
        "AGK-4001",
        {
          action: "refund",
          amount: 500.555,
          refundMethod: " bkash ",
          externalReference: " RF-1 ",
          refundDate: "2026-02-03T10:00:00Z",
          reason: "Damaged item",
          evidenceNote: " screenshot ",
          adminNote: " ok ",
          idempotencyKey: " key-1 ",
        },
        ACTOR
      );

      assert.equal(result.status, 200);
      assert.equal(result.data.ok, true);
      assert.equal(result.data.refundId, "ref-1");
      assert.ok(result.data.financials);
      assert.equal(paymentCreate.mock.callCount(), 0);

      const input = refund.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(input.orderNumber, "AGK-4001");
      assert.equal(input.orderId, OBJECT_ID);
      assert.equal(input.amount, 500.56);
      assert.equal(input.refundMethod, "bkash");
      assert.equal(input.externalReference, "RF-1");
      assert.equal(input.refundDate.toISOString(), "2026-02-03T10:00:00.000Z");
      assert.equal(input.reason, "Damaged item");
      assert.equal(input.requestedBy, ACTOR.user);
      assert.equal(input.evidenceNote, "screenshot");
      assert.equal(input.adminNote, "ok");
      assert.equal(input.idempotencyKey, "key-1");
      assert.equal(input.tenantId, ACTOR.tenantId);
    });

    test("falls back to method, reference, note and today's date", async (t) => {
      const { refund } = stub(t, unpaidCodOrder({ paymentStatus: "paid", paidAmount: 3000 }));

      await recordManualOrderPayment(
        "AGK-4001",
        { action: "refund", amount: 100, method: "nagad", reference: "REF-2", note: "Customer refund", refundDate: "not a date" },
        { ...ACTOR, user: undefined }
      );

      const input = refund.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(input.refundMethod, "nagad");
      assert.equal(input.externalReference, "REF-2");
      assert.equal(input.reason, "Customer refund");
      assert.equal(input.requestedBy, "admin");
      assert.ok(!Number.isNaN(input.refundDate.getTime()), "an invalid date becomes now");
      assert.equal(input.idempotencyKey, undefined);
    });

    test("with no method or note, uses manual_offline and the default reason", async (t) => {
      const { refund } = stub(t, unpaidCodOrder({ paymentStatus: "paid", paidAmount: 3000 }));
      await recordManualOrderPayment("AGK-4001", { action: "refund", amount: 100, reference: "REF-3" }, ACTOR);
      const input = refund.mock.calls[0].arguments[0] as Record<string, any>;
      assert.equal(input.refundMethod, "manual_offline");
      assert.equal(input.reason, "Manual offline refund recorded by admin");
    });

    test("a refund larger than the refundable balance returns 409; other failures 400", async (t) => {
      const { refund } = stub(t, unpaidCodOrder({ paymentStatus: "paid", paidAmount: 3000 }));

      refund.mock.mockImplementation((async () =>
        ({ ok: false, error: "Too much", code: "REFUND_AMOUNT_EXCEEDED" })) as never);
      let result = await recordManualOrderPayment("AGK-4001", { action: "refund", amount: 9999, reference: "R" }, ACTOR);
      assert.equal(result.status, 409);
      assert.deepEqual(result.data, { ok: false, error: "Too much", code: "REFUND_AMOUNT_EXCEEDED" });

      refund.mock.mockImplementation((async () =>
        ({ ok: false, error: "Order not found.", code: "ORDER_NOT_FOUND" })) as never);
      result = await recordManualOrderPayment("AGK-4001", { action: "refund", amount: 10, reference: "R" }, ACTOR);
      assert.equal(result.status, 400);
      assert.equal(result.data.code, "ORDER_NOT_FOUND");
    });
  });
});
