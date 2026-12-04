import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { Shipment } from "../../src/models/Shipment.ts";
import { Payment } from "../../src/models/Payment.ts";
import { Product } from "../../src/models/Product.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { reopenCancelledOrder } from "../../src/server/orders/services/order-reopen.service.ts";
import { ACTOR, OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

/** A cancelled COD order for two units of product 7. */
function cancelledCodOrder(extra: Record<string, unknown> = {}) {
  return {
    _id: OBJECT_ID,
    orderNumber: "AGK-2001",
    total: 1800,
    paidAmount: 0,
    paymentMethod: "cod",
    paymentStatus: "pending",
    orderStatus: "cancelled",
    shipmentStatus: "cancelled",
    shipmentBookingState: "cancelled",
    consignmentId: "CN-OLD",
    codSettlementStatus: "none",
    items: [{ productId: 7, name: "Panjabi", quantity: 2 }],
    statusHistory: [],
    ...extra,
  };
}

interface Setup {
  order?: Record<string, unknown> | null;
  shipments?: Record<string, unknown>[];
  payments?: Record<string, unknown>[];
  stock?: number; // stock_quantity of product 7 (managed)
  concurrentChange?: boolean; // the guarded order update matches nothing
}

describe("reopenCancelledOrder", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function stub(t: test.TestContext, setup: Setup = {}) {
    const order = setup.order === undefined ? cancelledCodOrder() : setup.order;
    let stock = setup.stock ?? 10;

    const findOne = t.mock.method(Order, "findOne", (() => query(order)) as never);
    t.mock.method(Shipment, "find", (() => query(setup.shipments ?? [])) as never);
    t.mock.method(Payment, "find", (() => query(setup.payments ?? [])) as never);
    t.mock.method(Product, "find", (() =>
      query([{ id: 7, name: "Panjabi", manage_stock: true, stock_quantity: stock }])) as never);
    const productUpdate = t.mock.method(Product, "findOneAndUpdate", ((filter: any, change: any) => {
      const inc = change.$inc.stock_quantity as number;
      const minimum = filter.stock_quantity?.$gte;
      if (typeof minimum === "number" && stock < minimum) return Promise.resolve(null);
      stock += inc;
      return Promise.resolve({ id: 7, stock_quantity: stock });
    }) as never);
    t.mock.method(Product, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    const orderUpdate = t.mock.method(Order, "findOneAndUpdate", ((_filter: unknown, change: any) =>
      query(setup.concurrentChange || !order ? null : { ...order, ...change.$set })) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);

    return { findOne, productUpdate, orderUpdate, audit, stock: () => stock };
  }

  test("requires a reason of at least 3 characters before touching the database", async (t) => {
    const { findOne } = stub(t);

    for (const body of [{}, { reason: "  " }, { reason: "ok" }, { reason: 42 }]) {
      const result = await reopenCancelledOrder("AGK-2001", body, ACTOR);
      assert.equal(result.status, 400);
      assert.equal(result.data.code, "ADMIN_REASON_REQUIRED");
    }
    assert.equal(findOne.mock.callCount(), 0);
  });

  test("returns 404 when the order does not exist", async (t) => {
    stub(t, { order: null });

    const result = await reopenCancelledOrder("AGK-404", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 404);
    assert.deepEqual(result.data, { error: "Order not found" });
  });

  test("refuses an order that is not cancelled", async (t) => {
    const { orderUpdate } = stub(t, { order: cancelledCodOrder({ orderStatus: "confirmed" }) });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "NOT_CANCELLED");
    assert.equal(orderUpdate.mock.callCount(), 0);
  });

  test("refuses while a courier shipment is still active", async (t) => {
    const { productUpdate } = stub(t, { shipments: [{ status: "in_transit" }] });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "ACTIVE_CONSIGNMENT_EXISTS");
    assert.equal(productUpdate.mock.callCount(), 0, "no stock is reserved");
  });

  test("cancelled, returned and failed shipments do not block a reopen", async (t) => {
    stub(t, { shipments: [{ status: "cancelled" }, { status: "returned" }, { status: "failed" }] });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 200);
  });

  test("refuses when a payment was refunded", async (t) => {
    stub(t, { payments: [{ status: "VALID", refundedAmount: 500 }] });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "PAYMENT_REFUNDED_LOCKED");
  });

  test("refuses a paid online order without a verified gateway payment", async (t) => {
    stub(t, {
      order: cancelledCodOrder({ paymentMethod: "sslcommerz", paymentStatus: "paid", paidAmount: 1800 }),
      payments: [{ status: "FAILED" }],
    });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "UNVERIFIED_PAID_GATEWAY");
  });

  test("refuses when stock is no longer available, without changing the order", async (t) => {
    const { orderUpdate } = stub(t, { stock: 1 });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "INSUFFICIENT_STOCK");
    assert.match(result.data.error, /Panjabi/);
    assert.equal(orderUpdate.mock.callCount(), 0);
  });

  test("reopens a cancelled COD order to pending, reserving stock and restoring the COD balance", async (t) => {
    const { orderUpdate, audit, stock } = stub(t, { stock: 10 });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "  Customer called back  " }, ACTOR);

    assert.equal(result.status, 200);
    assert.equal(result.data.ok, true);
    assert.equal(result.data.message, "Order #AGK-2001 successfully reopened to pending.");
    assert.equal(stock(), 8, "two units are reserved again");

    const [filter, change] = orderUpdate.mock.calls[0].arguments as [any, any];
    assert.deepEqual(filter, { _id: OBJECT_ID, orderStatus: "cancelled" }, "only a still-cancelled order is updated");
    assert.equal(change.$set.orderStatus, "pending");
    assert.equal(change.$set.paymentStatus, "pending");
    assert.equal(change.$set.shipmentBookingState, "not_booked");
    assert.equal(change.$set.shipmentStatus, "not_booked");
    assert.equal(change.$set.consignmentId, "");
    assert.equal(change.$set.trackingCode, "");
    assert.equal(change.$set.trackingUrl, null);
    assert.equal(change.$set.expectedCodAmount, 1800);
    assert.equal(change.$set.codSettlementStatus, "expected");
    assert.ok(change.$set.stockReservedAt instanceof Date);
    assert.equal(change.$set.stockReleasedAt, null);
    assert.equal(change.$set.stockCommittedAt, null);
    assert.equal(change.$push.statusHistory.previousStatus, "cancelled");
    assert.equal(change.$push.statusHistory.source, "admin_recovery");
    assert.match(change.$push.statusHistory.note, /^Order Reopened: Customer called back \(/);

    const order = result.data.order;
    assert.equal(order.id, "AGK-2001");
    assert.equal(order.status, "pending");
    assert.ok(Array.isArray(order.allowedNextStatuses));
    assert.equal(order.financials.orderTotal, 1800);

    const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
    assert.equal(entry.action, "order.reopen");
    assert.equal(entry.tenantId, "angkon-main");
    assert.equal(entry.targetId, "AGK-2001");
    assert.equal(entry.before.orderStatus, "cancelled");
    assert.equal(entry.after.orderStatus, "pending");
    assert.equal(entry.after.reason, "Customer called back");
  });

  test("a verified paid online order is restored to confirmed and paid, without a COD balance", async (t) => {
    const { orderUpdate } = stub(t, {
      order: cancelledCodOrder({ paymentMethod: "sslcommerz", paymentStatus: "paid", paidAmount: 1800 }),
      payments: [{ status: "VALID" }],
    });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 200);
    const change = orderUpdate.mock.calls[0].arguments[1] as any;
    assert.equal(change.$set.orderStatus, "confirmed");
    assert.equal(change.$set.paymentStatus, "paid");
    assert.equal("expectedCodAmount" in change.$set, false);
  });

  test("an existing COD settlement status is kept", async (t) => {
    const { orderUpdate } = stub(t, { order: cancelledCodOrder({ codSettlementStatus: "collected" }) });

    await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    const change = orderUpdate.mock.calls[0].arguments[1] as any;
    assert.equal(change.$set.expectedCodAmount, 1800);
    assert.equal("codSettlementStatus" in change.$set, false);
  });

  test("gives the stock back when the order changed in the meantime", async (t) => {
    const { audit, stock } = stub(t, { stock: 10, concurrentChange: true });

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, ACTOR);

    assert.equal(result.status, 409);
    assert.equal(result.data.code, "CONFLICT");
    assert.equal(stock(), 10, "the reservation is rolled back");
    assert.equal(audit.mock.callCount(), 0);
  });

  test("an audit log failure does not fail the reopen", async (t) => {
    stub(t);
    t.mock.method(AdminAuditLog, "create", (() => Promise.reject(new Error("audit down"))) as never);
    t.mock.method(console, "warn", () => {});

    const result = await reopenCancelledOrder("AGK-2001", { reason: "Customer asked" }, { ...ACTOR, user: undefined });

    assert.equal(result.status, 200);
  });
});
