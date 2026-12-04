import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { recordCodSettlement } from "../../src/server/orders/services/order-settlement.service.ts";
import { ACTOR, OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

/** A delivered COD order worth 2,500 with nothing collected yet. */
function deliveredCodOrder(extra: Record<string, unknown> = {}) {
  return {
    _id: OBJECT_ID,
    orderNumber: "AGK-1001",
    total: 2500,
    paidAmount: 0,
    paymentMethod: "cod",
    paymentStatus: "pending",
    orderStatus: "delivered",
    collectedCodAmount: 0,
    settledCodAmount: 0,
    courierCharge: 0,
    codSettlementStatus: "expected",
    ...extra,
  };
}

describe("recordCodSettlement", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  /** Stubs the order lookup, the update (echoing $set onto the order) and the audit log. */
  function stubOrder(t: test.TestContext, order: Record<string, unknown> | null) {
    const findOne = t.mock.method(Order, "findOne", () => Promise.resolve(order) as never);
    const update = t.mock.method(Order, "findOneAndUpdate", ((_filter: unknown, change: { $set: object }) =>
      query(order ? { ...order, ...change.$set } : null)) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    return { findOne, update, audit };
  }

  test("returns 404 when the order does not exist, looking it up by order number only", async (t) => {
    const { findOne, update, audit } = stubOrder(t, null);

    const result = await recordCodSettlement("AGK-404", { settledCodAmount: 100 }, ACTOR);

    assert.equal(result.status, 404);
    assert.deepEqual(result.data, { error: "Order not found" });
    assert.deepEqual(findOne.mock.calls[0].arguments[0], { orderNumber: "AGK-404" });
    assert.equal(update.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
  });

  test("looks an ObjectId-shaped id up by order number or _id", async (t) => {
    const { findOne } = stubOrder(t, deliveredCodOrder());

    await recordCodSettlement(OBJECT_ID, {}, ACTOR);

    assert.deepEqual(findOne.mock.calls[0].arguments[0], {
      $or: [{ orderNumber: OBJECT_ID }, { _id: OBJECT_ID }],
    });
  });

  test("marks the order settled when the remittance equals collected minus courier charge", async (t) => {
    const { update, audit } = stubOrder(t, deliveredCodOrder());

    const result = await recordCodSettlement(
      "AGK-1001",
      { collectedCodAmount: 2500, settledCodAmount: 2380, courierCharge: 120, settlementNote: "  Payout #77  " },
      ACTOR
    );

    assert.equal(result.status, 200);
    assert.equal(result.data.ok, true);
    assert.equal(result.data.codSettlementStatus, "settled");
    assert.equal(result.data.discrepancyAmount, 0);
    assert.equal(result.data.financials.settledCodAmount, 2380);
    assert.equal(result.data.financials.courierCharge, 120);

    const [filter, change] = update.mock.calls[0].arguments as [unknown, { $set: Record<string, unknown> }];
    assert.deepEqual(filter, { _id: OBJECT_ID });
    assert.equal(change.$set.collectedCodAmount, 2500);
    assert.equal(change.$set.settledCodAmount, 2380);
    assert.equal(change.$set.courierCharge, 120);
    assert.equal(change.$set.settlementNote, "Payout #77");
    assert.equal(change.$set.codSettlementStatus, "settled");
    assert.ok(change.$set.settledAt instanceof Date, "settledAt is stamped when settled");

    const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
    assert.equal(entry.action, "order.cod.settlement_reconcile");
    assert.equal(entry.tenantId, "angkon-main");
    assert.equal(entry.actor, ACTOR.user);
    assert.equal(entry.targetId, "AGK-1001");
    assert.equal(entry.before.codSettlementStatus, "expected");
    assert.equal(entry.after.discrepancyAmount, 0);
    assert.equal(entry.ip, ACTOR.ip);
    assert.equal(entry.userAgent, ACTOR.userAgent);
  });

  test("records a discrepancy when the remittance is short", async (t) => {
    const { update } = stubOrder(t, deliveredCodOrder());

    const result = await recordCodSettlement(
      "AGK-1001",
      { collectedCodAmount: 2500, settledCodAmount: 2300, courierCharge: 120 },
      ACTOR
    );

    assert.equal(result.data.codSettlementStatus, "discrepancy");
    assert.equal(result.data.discrepancyAmount, 80);
    const change = update.mock.calls[0].arguments[1] as { $set: Record<string, unknown> };
    assert.ok(change.$set.settledAt instanceof Date, "settledAt is stamped for a discrepancy too");
  });

  test("markSettled: false only records the collection, without settledAt", async (t) => {
    const { update } = stubOrder(t, deliveredCodOrder());

    const result = await recordCodSettlement(
      "AGK-1001",
      { markSettled: false, collectedCodAmount: 2500 },
      ACTOR
    );

    assert.equal(result.data.codSettlementStatus, "collected");
    const change = update.mock.calls[0].arguments[1] as { $set: Record<string, unknown> };
    assert.equal(change.$set.codSettlementStatus, "collected");
    assert.equal("settledAt" in change.$set, false);
  });

  test("markSettled: false on an order with nothing to collect sets status none", async (t) => {
    stubOrder(
      t,
      deliveredCodOrder({ paymentMethod: "sslcommerz", paymentStatus: "paid", paidAmount: 2500, codSettlementStatus: "" })
    );

    const result = await recordCodSettlement("AGK-1001", { markSettled: false, collectedCodAmount: 0 }, ACTOR);

    assert.equal(result.data.codSettlementStatus, "none");
  });

  test("negative or non-numeric amounts fall back to the order's current values", async (t) => {
    const { update } = stubOrder(
      t,
      deliveredCodOrder({ collectedCodAmount: 2500, settledCodAmount: 1000, courierCharge: 60 })
    );

    await recordCodSettlement(
      "AGK-1001",
      { collectedCodAmount: -1, settledCodAmount: "abc", courierCharge: -5 },
      ACTOR
    );

    const change = update.mock.calls[0].arguments[1] as { $set: Record<string, unknown> };
    assert.equal(change.$set.collectedCodAmount, 2500);
    assert.equal(change.$set.settledCodAmount, 1000);
    assert.equal(change.$set.courierCharge, 60);
  });

  test("amounts are rounded to two decimals", async (t) => {
    const { update } = stubOrder(t, deliveredCodOrder());

    await recordCodSettlement("AGK-1001", { collectedCodAmount: 2500, settledCodAmount: 2379.999, courierCharge: 120.004 }, ACTOR);

    const change = update.mock.calls[0].arguments[1] as { $set: Record<string, unknown> };
    assert.equal(change.$set.settledCodAmount, 2380);
    assert.equal(change.$set.courierCharge, 120);
  });

  test("the actor defaults to admin, and an audit log failure does not fail the request", async (t) => {
    stubOrder(t, deliveredCodOrder());
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.reject(new Error("audit down"))) as never);
    t.mock.method(console, "warn", () => {});

    const result = await recordCodSettlement(
      "AGK-1001",
      { collectedCodAmount: 2500, settledCodAmount: 2500 },
      { ...ACTOR, user: undefined }
    );

    assert.equal(result.status, 200);
    assert.equal((audit.mock.calls[0].arguments[0] as Record<string, unknown>).actor, "admin");
  });
});
