import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { applyCodFallback } from "../../src/server/orders/services/order-cod-fallback.service.ts";
import { ACTOR, query, useFakeConnection } from "./helpers/fake-db.ts";

/** An unpaid-balance SSLCOMMERZ order: 3,500 total, 500 paid in advance. Mutable like a Mongoose document. */
function onlineOrder(extra: Record<string, unknown> = {}) {
  const doc: Record<string, any> = {
    orderNumber: "AGK-3001",
    total: 3500,
    paidAmount: 500,
    paymentMethod: "sslcommerz",
    paymentStatus: "partially_paid",
    orderStatus: "confirmed",
    expectedCodAmount: 0,
    codSettlementStatus: "none",
    statusHistory: [],
    adminNotes: [],
    ...extra,
  };
  doc.save = async () => doc;
  return doc;
}

const VALID_BODY = { customerAgreed: true, reason: "Card failed, customer pays cash" };

describe("applyCodFallback", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function stub(t: test.TestContext, order: Record<string, any> | null) {
    t.mock.method(Order, "findOne", (() => query(order)) as never);
    const save = order ? t.mock.method(order, "save") : null;
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    return { save, audit };
  }

  test("returns 404 when the order does not exist", async (t) => {
    stub(t, null);
    const result = await applyCodFallback("AGK-404", VALID_BODY, ACTOR);
    assert.equal(result.status, 404);
    assert.deepEqual(result.data, { error: "Order not found" });
  });

  for (const orderStatus of ["cancelled", "refunded", "failed"]) {
    test(`refuses a ${orderStatus} order`, async (t) => {
      const { save } = stub(t, onlineOrder({ orderStatus }));
      const result = await applyCodFallback("AGK-3001", VALID_BODY, ACTOR);
      assert.equal(result.status, 400);
      assert.equal(result.data.error, "Cannot switch payment method for a cancelled or refunded order.");
      assert.equal(save!.mock.callCount(), 0);
    });
  }

  test("refuses a fully paid order", async (t) => {
    stub(t, onlineOrder({ paymentStatus: "paid" }));
    const result = await applyCodFallback("AGK-3001", VALID_BODY, ACTOR);
    assert.equal(result.status, 400);
    assert.equal(result.data.error, "Cannot convert a fully paid order to Cash on Delivery.");
  });

  test("refuses an order that is already COD", async (t) => {
    stub(t, onlineOrder({ paymentMethod: "cod" }));
    const result = await applyCodFallback("AGK-3001", VALID_BODY, ACTOR);
    assert.equal(result.status, 400);
    assert.equal(result.data.error, "This order is already set to Cash on Delivery.");
  });

  test("requires the customer's agreement", async (t) => {
    const { save } = stub(t, onlineOrder());
    const result = await applyCodFallback("AGK-3001", { reason: VALID_BODY.reason }, ACTOR);
    assert.equal(result.status, 422);
    assert.match(result.data.error, /Customer consent is required/);
    assert.equal(save!.mock.callCount(), 0);
  });

  test("requires a reason of at least 5 characters", async (t) => {
    stub(t, onlineOrder());
    for (const reason of [undefined, "", "  ok  ", "four"]) {
      const result = await applyCodFallback("AGK-3001", { customerAgreed: true, reason }, ACTOR);
      assert.equal(result.status, 422);
      assert.match(result.data.error, /min 5 characters/);
    }
  });

  test("switches to COD, collecting only the outstanding balance", async (t) => {
    const order = onlineOrder();
    const { save, audit } = stub(t, order);

    const result = await applyCodFallback("AGK-3001", { customerAgreed: true, reason: "  Card failed twice  " }, ACTOR);

    assert.equal(result.status, 200);
    assert.equal(result.data.ok, true);
    assert.equal(result.data.order.paymentMethod, "cod");
    assert.equal(result.data.order.paymentStatus, "partially_paid", "payment status is not changed");
    assert.equal(result.data.order.expectedCodAmount, 3000);
    assert.equal(result.data.order.codSettlementStatus, "expected");
    assert.equal(result.data.order.financials.codAmountToCollect, 3000);
    assert.match(result.data.message, /^Order #AGK-3001 successfully switched to COD/);
    assert.equal(save!.mock.callCount(), 1);

    assert.equal(order.statusHistory.length, 1);
    assert.equal(order.statusHistory[0].status, "confirmed");
    assert.equal(order.statusHistory[0].previousStatus, "confirmed");
    assert.equal(order.statusHistory[0].source, "admin_cod_fallback");
    assert.equal(order.statusHistory[0].actor, ACTOR.user);
    assert.match(order.statusHistory[0].note, /from sslcommerz to COD .*"Card failed twice"/);
    assert.equal(order.adminNotes.length, 1);
    assert.match(order.adminNotes[0].text, /^\[COD Fallback\]/);
    assert.equal(typeof order.adminNotes[0].id, "string");

    const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
    assert.equal(entry.action, "order.payment.cod_fallback");
    assert.equal(entry.tenantId, "angkon-main");
    assert.equal(entry.targetId, "AGK-3001");
    assert.deepEqual(entry.before, {
      paymentMethod: "sslcommerz",
      paymentStatus: "partially_paid",
      expectedCodAmount: 0,
      codSettlementStatus: "none",
    });
    assert.deepEqual(entry.after, {
      paymentMethod: "cod",
      paymentStatus: "partially_paid", // a part-paid order keeps its status
      expectedCodAmount: 3000,
      codSettlementStatus: "expected",
      reason: "Card failed twice",
      customerAgreed: true,
    });
  });

  test("an order with nothing left to pay gets settlement status none", async (t) => {
    stub(t, onlineOrder({ paidAmount: 3500 }));
    const result = await applyCodFallback("AGK-3001", VALID_BODY, ACTOR);
    assert.equal(result.data.order.expectedCodAmount, 0);
    assert.equal(result.data.order.codSettlementStatus, "none");
  });

  test("missing history arrays are created", async (t) => {
    const order = onlineOrder({ statusHistory: undefined, adminNotes: undefined });
    stub(t, order);
    await applyCodFallback("AGK-3001", VALID_BODY, ACTOR);
    assert.equal(order.statusHistory.length, 1);
    assert.equal(order.adminNotes.length, 1);
  });

  test("empty tenant, user and user agent fall back to defaults", async (t) => {
    const { audit } = stub(t, onlineOrder());
    await applyCodFallback("AGK-3001", VALID_BODY, { user: undefined, tenantId: "", ip: "127.0.0.1", userAgent: "" });
    const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
    assert.equal(entry.tenantId, "angkon-main");
    assert.equal(entry.actor, "admin");
    assert.equal(entry.userAgent, undefined);
  });

  test("an audit log failure is reported as an error (it is not caught)", async (t) => {
    stub(t, onlineOrder());
    t.mock.method(AdminAuditLog, "create", (() => Promise.reject(new Error("audit down"))) as never);
    await assert.rejects(applyCodFallback("AGK-3001", VALID_BODY, ACTOR), /audit down/);
  });
});
