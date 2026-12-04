import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { Shipment } from "../../src/models/Shipment.ts";
import { Settings } from "../../src/models/Settings.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import {
  getAdminOrderView,
  updateAdminOrder,
} from "../../src/server/orders/services/admin-order-update.service.ts";
import { ACTOR, OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

/** A confirmed COD order worth 3,000 (a lean, plain object). */
function codOrder(extra: Record<string, unknown> = {}) {
  return {
    _id: OBJECT_ID,
    orderNumber: "AGK-5001",
    total: 3000,
    paidAmount: 0,
    paymentMethod: "cod",
    paymentStatus: "pending",
    orderStatus: "confirmed",
    codSettlementStatus: "expected",
    shipmentStatus: "not_booked",
    notes: "",
    ...extra,
  };
}

interface Setup {
  order?: Record<string, unknown> | null;
  activeShipment?: Record<string, unknown> | null;
}

describe("updateAdminOrder", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function stub(t: test.TestContext, setup: Setup = {}) {
    const order = setup.order === undefined ? codOrder() : setup.order;
    let current: Record<string, unknown> | null = order ? { ...order } : null;

    const findOne = t.mock.method(Order, "findOne", (() => query(order)) as never);
    const shipmentFind = t.mock.method(Shipment, "findOne", (() => query(setup.activeShipment ?? null)) as never);
    const update = t.mock.method(Order, "findOneAndUpdate", ((_q: unknown, ops: any) => {
      if (current) current = { ...current, ...ops.$set };
      return query(current);
    }) as never);
    const findById = t.mock.method(Order, "findById", (() => query(current)) as never);
    const updateOne = t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    t.mock.method(Settings, "findOne", (() => query(null)) as never); // courier settings: auto-book off
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    return { findOne, shipmentFind, update, findById, updateOne, audit };
  }

  test("returns 404 when the order does not exist", async (t) => {
    stub(t, { order: null });
    const result = await updateAdminOrder("AGK-404", { status: "processing" }, ACTOR);
    assert.equal(result.status, 404);
    assert.deepEqual(result.data, { error: "Order not found" });
  });

  test("rejects an unknown or non-string order status", async (t) => {
    const { update } = stub(t);
    for (const status of ["teleported", 5, null, "CONFIRMED"]) {
      const result = await updateAdminOrder("AGK-5001", { status }, ACTOR);
      assert.equal(result.status, 400);
      assert.deepEqual(result.data, { error: "Invalid order status." });
    }
    assert.equal(update.mock.callCount(), 0);
  });

  test("a cancelled order is locked from status edits", async (t) => {
    stub(t, { order: codOrder({ orderStatus: "cancelled" }) });
    const result = await updateAdminOrder("AGK-5001", { status: "pending" }, ACTOR);
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "ORDER_CANCELLED_LOCKED");
  });

  test("refuses a transition the workflow does not allow", async (t) => {
    stub(t, { order: codOrder({ orderStatus: "delivered" }) });
    const result = await updateAdminOrder("AGK-5001", { status: "pending" }, ACTOR);
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "INVALID_STATUS_TRANSITION");
    assert.equal(result.data.error, 'Invalid status transition from "delivered" to "pending".');
    assert.deepEqual(result.data.allowedNextStatuses, ["returned", "completed", "refunded"]);
  });

  test("returned and refunded need an admin reason", async (t) => {
    stub(t, { order: codOrder({ orderStatus: "delivered" }) });
    for (const status of ["returned", "refunded"]) {
      const result = await updateAdminOrder("AGK-5001", { status, reason: "   " }, ACTOR);
      assert.equal(result.status, 400);
      assert.equal(result.data.code, "ADMIN_REASON_REQUIRED");
    }
  });

  test("an order booked through the Steadfast API cannot be marked shipped by hand", async (t) => {
    stub(t, {
      order: codOrder({ orderStatus: "ready_to_ship", courier: "steadfast", consignmentId: "SF-1", shipmentStatus: "in_review" }),
    });
    const result = await updateAdminOrder("AGK-5001", { status: "shipped" }, ACTOR);
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "COURIER_API_MANAGED");
  });

  test("forceCourierOverride lets an admin mark a Steadfast order shipped", async (t) => {
    stub(t, {
      order: codOrder({ orderStatus: "ready_to_ship", courier: "steadfast", consignmentId: "SF-1", shipmentStatus: "in_review" }),
    });
    const result = await updateAdminOrder("AGK-5001", { status: "shipped", forceCourierOverride: true }, ACTOR);
    assert.equal(result.status, 200);
    assert.equal(result.data.status, "shipped");
  });

  test("refuses Ready to Ship when the courier would collect more than the order balance", async (t) => {
    const { shipmentFind, update } = stub(t, {
      order: codOrder({ orderStatus: "processing", paidAmount: 1000, paymentStatus: "partially_paid" }),
      activeShipment: { consignmentId: "SF-9", codAmount: 3000, status: "in_review" },
    });

    const result = await updateAdminOrder("AGK-5001", { status: "ready_to_ship" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "COURIER_COD_PAYMENT_MISMATCH");
    assert.equal(result.data.courierCodAmount, 3000);
    assert.equal(result.data.currentCollectibleAmount, 2000);
    assert.equal(result.data.consignmentId, "SF-9");
    assert.equal((shipmentFind.mock.calls[0].arguments[0] as any).orderId, OBJECT_ID);
    assert.equal(update.mock.callCount(), 0);
  });

  test("allows Ready to Ship when the courier amount matches the balance", async (t) => {
    stub(t, {
      order: codOrder({ orderStatus: "processing" }),
      activeShipment: { consignmentId: "SF-9", codAmount: 3000, status: "in_review" },
    });
    const result = await updateAdminOrder("AGK-5001", { status: "ready_to_ship" }, ACTOR);
    assert.equal(result.status, 200);
  });

  test("Ready to Ship together with paymentStatus paid is saved (regression: lean order had no toObject)", async (t) => {
    stub(t, { order: codOrder({ orderStatus: "processing" }), activeShipment: null });
    const result = await updateAdminOrder("AGK-5001", { status: "ready_to_ship", paymentStatus: "paid" }, ACTOR);
    assert.equal(result.status, 200);
    assert.equal(result.data.status, "ready_to_ship");
    assert.equal(result.data.paymentStatus, "paid");
  });

  test("marking paid while a parcel still collects cash refuses Ready to Ship", async (t) => {
    const { update } = stub(t, {
      order: codOrder({ orderStatus: "processing" }),
      activeShipment: { consignmentId: "SF-9", codAmount: 3000, status: "in_review" },
    });
    const result = await updateAdminOrder("AGK-5001", { status: "ready_to_ship", paymentStatus: "paid" }, ACTOR);
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "COURIER_COD_PAYMENT_MISMATCH");
    assert.equal(result.data.courierCodAmount, 3000);
    assert.equal(result.data.currentCollectibleAmount, 0, "a paid order has nothing left to collect");
    assert.equal(update.mock.callCount(), 0);
  });

  test("marking paid with a parcel that collects nothing allows Shipped", async (t) => {
    stub(t, {
      order: codOrder({ orderStatus: "ready_to_ship" }),
      activeShipment: { consignmentId: "SF-9", codAmount: 0, status: "in_review" },
    });
    const result = await updateAdminOrder("AGK-5001", { status: "shipped", paymentStatus: "paid" }, ACTOR);
    assert.equal(result.status, 200);
    assert.equal(result.data.status, "shipped");
  });

  test("a status change is saved with history, an audit entry and the next allowed statuses", async (t) => {
    const { update, audit } = stub(t);

    const result = await updateAdminOrder("AGK-5001", { status: "processing", reason: "  Packing now  " }, ACTOR);

    assert.equal(result.status, 200);
    assert.equal(result.data.id, "AGK-5001");
    assert.equal(result.data.status, "processing");
    assert.equal(result.data.payment_status, "pending");
    assert.deepEqual(result.data.allowedNextStatuses, ["ready_to_ship", "shipped", "cancelled", "on-hold"]);
    assert.equal(result.data.financials.orderTotal, 3000);
    assert.equal("autoBook" in result.data, false, "auto-book is off, so nothing is attempted");
    assert.equal("orderCancelled" in result.data, false);

    const [filter, ops] = update.mock.calls[0].arguments as [unknown, any];
    assert.deepEqual(filter, { orderNumber: "AGK-5001" });
    assert.deepEqual(ops.$set, { orderStatus: "processing" });
    assert.equal(ops.$push.statusHistory.status, "processing");
    assert.equal(ops.$push.statusHistory.previousStatus, "confirmed");
    assert.equal(ops.$push.statusHistory.note, "Packing now");
    assert.equal(ops.$push.statusHistory.source, "admin");
    assert.equal(ops.$push.statusHistory.actor, ACTOR.user);

    const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
    assert.equal(entry.action, "order.status.update");
    assert.equal(entry.tenantId, "angkon-main");
    assert.deepEqual(entry.before, { orderStatus: "confirmed", paymentStatus: "pending", notes: "" });
    assert.deepEqual(entry.after, { orderStatus: "processing", paymentStatus: "pending", notes: "" });
  });

  test("without a reason the history note says what changed", async (t) => {
    const { update } = stub(t);
    await updateAdminOrder("AGK-5001", { status: "processing" }, ACTOR);
    const ops = update.mock.calls[0].arguments[1] as any;
    assert.equal(ops.$push.statusHistory.note, "Status changed to processing");
  });

  test("setting the same status adds no history and no audit entry", async (t) => {
    const { update, audit } = stub(t);
    const result = await updateAdminOrder("AGK-5001", { status: "confirmed" }, ACTOR);
    assert.equal(result.status, 200);
    assert.equal("$push" in (update.mock.calls[0].arguments[1] as any), false);
    assert.equal(audit.mock.callCount(), 0);
  });

  test("rejects an unknown payment status", async (t) => {
    stub(t);
    const result = await updateAdminOrder("AGK-5001", { paymentStatus: "maybe" }, ACTOR);
    assert.equal(result.status, 400);
    assert.deepEqual(result.data, { error: "Invalid payment status." });
  });

  test("an online order cannot be marked paid without confirming offline collection", async (t) => {
    stub(t, { order: codOrder({ paymentMethod: "sslcommerz" }) });
    const result = await updateAdminOrder("AGK-5001", { paymentStatus: "paid" }, ACTOR);
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "ONLINE_PAYMENT_VALIDATION_REQUIRED");
  });

  test("marking paid sets the paid amount, clears the COD balance and commits stock", async (t) => {
    const { update, updateOne, audit } = stub(t, { order: codOrder({ paymentMethod: "sslcommerz" }) });

    const result = await updateAdminOrder("AGK-5001", { paymentStatus: "paid", confirmOfflineCollection: true }, ACTOR);

    assert.equal(result.status, 200);
    const ops = update.mock.calls[0].arguments[1] as any;
    assert.equal(ops.$set.paymentStatus, "paid");
    assert.equal(ops.$set.paidAmount, 3000);
    assert.equal(ops.$set.expectedCodAmount, 0);
    assert.equal(ops.$set.codSettlementStatus, "none");
    assert.ok(ops.$set.paidAt instanceof Date);
    assert.equal(updateOne.mock.callCount(), 1, "commitStockForOrder runs");
    assert.ok("stockReservedAt" in (updateOne.mock.calls[0].arguments[0] as any));
    assert.equal((audit.mock.calls[0].arguments[0] as any).action, "order.payment.status_update");
  });

  test("marking payment failed stamps failedAt", async (t) => {
    const { update } = stub(t);
    await updateAdminOrder("AGK-5001", { paymentStatus: "failed" }, ACTOR);
    assert.ok((update.mock.calls[0].arguments[1] as any).$set.failedAt instanceof Date);
  });

  test("notes are trimmed, capped at 1,000 characters and audited as a notes update", async (t) => {
    const { update, audit } = stub(t);
    await updateAdminOrder("AGK-5001", { notes: `  ${"x".repeat(1200)}  ` }, { ...ACTOR, user: undefined });
    const ops = update.mock.calls[0].arguments[1] as any;
    assert.equal(ops.$set.notes.length, 1000);
    const entry = audit.mock.calls[0].arguments[0] as any;
    assert.equal(entry.action, "order.notes.update");
    assert.equal(entry.actor, "unknown", "this service's audit actor fallback is 'unknown', not 'admin'");
  });

  test("a body with nothing to change returns 400", async (t) => {
    const { update } = stub(t);
    const result = await updateAdminOrder("AGK-5001", { unrelated: true }, ACTOR);
    assert.equal(result.status, 400);
    assert.deepEqual(result.data, { error: "No valid fields to update." });
    assert.equal(update.mock.callCount(), 0);
  });
});

describe("getAdminOrderView", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function asDocument(data: Record<string, unknown>) {
    return { ...data, toObject: () => ({ ...data }) };
  }

  test("returns 404 when the order does not exist", async (t) => {
    t.mock.method(Order, "findOne", (() => Promise.resolve(null)) as never);
    const result = await getAdminOrderView("AGK-404");
    assert.equal(result.status, 404);
  });

  test("returns the order with financials, allowed statuses and no-store caching", async (t) => {
    t.mock.method(Order, "findOne", (() => Promise.resolve(asDocument(codOrder()))) as never);
    const result = await getAdminOrderView("AGK-5001");
    assert.equal(result.status, 200);
    assert.deepEqual(result.headers, { "Cache-Control": "no-store" });
    assert.equal(result.data.id, "AGK-5001");
    assert.equal(result.data.status, "confirmed");
    assert.equal(result.data.isSteadfastApiManaged, false);
    assert.deepEqual(result.data.allowedNextStatuses, ["processing", "ready_to_ship", "shipped", "cancelled"]);
    assert.equal(result.data.financials.codAmountToCollect, 3000);
  });

  test("hides shipped and delivered for an order managed by the Steadfast API", async (t) => {
    t.mock.method(Order, "findOne", (() =>
      Promise.resolve(asDocument(codOrder({ courier: "steadfast", trackingCode: "TRK", shipmentStatus: "in_review" })))) as never);
    const result = await getAdminOrderView("AGK-5001");
    assert.equal(result.data.isSteadfastApiManaged, true);
    assert.deepEqual(result.data.allowedNextStatuses, ["processing", "ready_to_ship", "cancelled"]);
  });
});
