/**
 * Confirmation calls for unpaid Cash on Delivery orders: who needs a call,
 * how outcomes are stored, and that courier booking waits for "confirmed".
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { Shipment } from "../../src/models/Shipment.ts";
import { Settings } from "../../src/models/Settings.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { recordOrderCallOutcome } from "../../src/server/orders/services/order-call-confirmation.service.ts";
import {
  checkCourierBookingEligibility,
  isCallConfirmationRequired,
  needsCallConfirmation,
} from "../../src/lib/orders/workflow.ts";
import { ACTOR, OBJECT_ID, query, useFakeConnection } from "./helpers/fake-db.ts";

function codOrder(extra: Record<string, unknown> = {}) {
  return {
    _id: OBJECT_ID,
    orderNumber: "AGK-7001",
    total: 2580,
    paidAmount: 0,
    paymentMethod: "cod",
    paymentStatus: "pending",
    orderStatus: "pending",
    codSettlementStatus: "expected",
    shipmentStatus: "not_booked",
    callConfirmation: null,
    notes: "",
    ...extra,
  };
}

describe("call confirmation rules", () => {
  test("only unpaid Cash on Delivery orders need a call", () => {
    assert.equal(isCallConfirmationRequired({ paymentMethod: "cod", paymentStatus: "pending", paidAmount: 0 }), true);
    assert.equal(isCallConfirmationRequired({ paymentMethod: "sslcommerz", paymentStatus: "paid" }), false);
    assert.equal(isCallConfirmationRequired({ paymentMethod: "cod", paymentStatus: "paid" }), false);
    assert.equal(isCallConfirmationRequired({ paymentMethod: "cod", paymentStatus: "partially_paid", paidAmount: 200 }), false);
    assert.equal(isCallConfirmationRequired({ paymentMethod: "cod", paymentStatus: "pending", paidAmount: 100 }), false);
  });

  test("a call is needed only while the order is open and not yet confirmed", () => {
    const base = { paymentMethod: "cod", paymentStatus: "pending", paidAmount: 0 };
    for (const orderStatus of ["pending", "confirmed", "processing", "on-hold"]) {
      assert.equal(needsCallConfirmation({ ...base, orderStatus }), true, orderStatus);
      assert.equal(needsCallConfirmation({ ...base, orderStatus, callStatus: "no_answer" }), true, orderStatus);
      assert.equal(needsCallConfirmation({ ...base, orderStatus, callStatus: "confirmed" }), false, orderStatus);
    }
    for (const orderStatus of ["shipped", "delivered", "cancelled", "returned"]) {
      assert.equal(needsCallConfirmation({ ...base, orderStatus }), false, orderStatus);
    }
  });

  test("courier booking waits for a confirmed call on unpaid COD orders", () => {
    const order = { orderStatus: "confirmed", paymentMethod: "cod", paymentStatus: "pending", paidAmount: 0, shipmentBookingState: "not_booked" };
    for (const callStatus of [null, "pending", "no_answer"]) {
      const res = checkCourierBookingEligibility({ ...order, callStatus });
      assert.equal(res.ok, false);
      assert.equal(!res.ok && res.code, "CALL_CONFIRMATION_REQUIRED");
    }
    assert.equal(checkCourierBookingEligibility({ ...order, callStatus: "confirmed" }).ok, true);
    // Paid online orders never need a call.
    assert.equal(
      checkCourierBookingEligibility({ ...order, paymentMethod: "sslcommerz", paymentStatus: "paid", paidAmount: 2580, total: 2580, callStatus: null }).ok,
      true
    );
  });

  test("every server booking path passes the order's call status", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of [
      "src/server/courier/core/courier-service.ts",
      "src/server/orders/services/order-details.service.ts",
      "src/server/orders/services/order-shipment.service.ts",
    ]) {
      const src = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
      assert.ok(src.includes("callStatus: order.callConfirmation?.status ?? null"), file);
    }
  });
});

describe("recordOrderCallOutcome", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function stub(t: test.TestContext, order: Record<string, unknown> | null) {
    let current: Record<string, unknown> | null = order ? { ...order } : null;
    const updates: any[] = [];
    t.mock.method(Order, "findOne", (() => query(current)) as never);
    t.mock.method(Order, "findById", (() => query(current)) as never);
    const updateOne = t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    t.mock.method(Order, "findOneAndUpdate", ((_q: unknown, ops: any) => {
      updates.push(ops);
      if (current) {
        const next: Record<string, unknown> = { ...current };
        for (const [k, v] of Object.entries(ops.$set || {})) {
          if (k.startsWith("callConfirmation.")) {
            next.callConfirmation = { ...(next.callConfirmation as object), [k.slice(17)]: v };
          } else next[k] = v;
        }
        current = next;
      }
      return query(current);
    }) as never);
    t.mock.method(Shipment, "findOne", (() => query(null)) as never);
    t.mock.method(Settings, "findOne", (() => query(null)) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    return { updates, updateOne, audit };
  }

  test("returns 404 for an unknown order", async (t) => {
    stub(t, null);
    const res = await recordOrderCallOutcome("AGK-0000", { outcome: "confirmed" }, ACTOR);
    assert.equal(res.status, 404);
  });

  test("refuses a call on a paid online order", async (t) => {
    const { updates } = stub(t, codOrder({ paymentMethod: "sslcommerz", paymentStatus: "paid", paidAmount: 2580 }));
    const res = await recordOrderCallOutcome("AGK-7001", { outcome: "confirmed" }, ACTOR);
    assert.equal(res.status, 409);
    assert.equal(res.data.code, "CALL_NOT_REQUIRED");
    assert.equal(updates.length, 0);
  });

  test("refuses a call once the order has shipped", async (t) => {
    const { updates } = stub(t, codOrder({ orderStatus: "shipped" }));
    const res = await recordOrderCallOutcome("AGK-7001", { outcome: "no_answer" }, ACTOR);
    assert.equal(res.status, 409);
    assert.equal(res.data.code, "CALL_ORDER_CLOSED");
    assert.equal(updates.length, 0);
  });

  test("no answer counts the attempt, adds a note and keeps the order pending", async (t) => {
    const { updates, updateOne, audit } = stub(t, codOrder());
    const res = await recordOrderCallOutcome("AGK-7001", { outcome: "no_answer", note: "Phone off" }, ACTOR);
    assert.equal(res.status, 200);
    assert.equal(updateOne.mock.callCount(), 1, "creates the call record first");
    assert.equal(updates.length, 1, "no order status change");
    assert.equal(updates[0].$set["callConfirmation.status"], "no_answer");
    assert.deepEqual(updates[0].$inc, { "callConfirmation.attempts": 1 });
    assert.equal(updates[0].$push.adminNotes.text, "Called customer, no answer: Phone off");
    assert.equal(updates[0].$set["callConfirmation.confirmedAt"], undefined);
    assert.equal(audit.mock.calls[0].arguments[0].action, "order.call_confirmation");
    assert.equal(res.data.statusUpdate, null);
  });

  test("a confirmed call on a pending order also confirms the order", async (t) => {
    const { updates } = stub(t, codOrder());
    const res = await recordOrderCallOutcome("AGK-7001", { outcome: "confirmed" }, ACTOR);
    assert.equal(res.status, 200);
    assert.equal(updates[0].$set["callConfirmation.status"], "confirmed");
    assert.equal(updates[0].$set["callConfirmation.confirmedBy"], ACTOR.user);
    assert.ok(updates[0].$set["callConfirmation.confirmedAt"] instanceof Date);
    assert.ok(updates.length >= 2, "status update ran");
    assert.equal(updates[1].$set.orderStatus, "confirmed");
    assert.equal(res.data.orderStatus, "confirmed");
    assert.equal(res.data.statusUpdate.ok, true);
  });

  test("a confirmed call on an already confirmed order does not change its status", async (t) => {
    const { updates } = stub(t, codOrder({ orderStatus: "confirmed", callConfirmation: { status: "no_answer", attempts: 2 } }));
    const res = await recordOrderCallOutcome("AGK-7001", { outcome: "confirmed" }, ACTOR);
    assert.equal(res.status, 200);
    assert.equal(updates.length, 1);
    assert.equal(res.data.statusUpdate, null);
  });

  test("confirming twice is harmless", async (t) => {
    const { updates } = stub(t, codOrder({ orderStatus: "confirmed", callConfirmation: { status: "confirmed", attempts: 1 } }));
    const res = await recordOrderCallOutcome("AGK-7001", { outcome: "confirmed" }, ACTOR);
    assert.equal(res.status, 200);
    assert.equal(res.data.alreadyConfirmed, true);
    assert.equal(updates.length, 0);
  });
});

describe("orders list and admin UI", () => {
  const read = async (file: string) =>
    (await import("node:fs")).readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

  test("Needs Call has a filter and a count, and Ready to Book leaves those orders out", async () => {
    const q = await read("src/server/orders/services/order-query.service.ts");
    assert.ok(q.includes('status === "needs_call"'));
    assert.ok(q.includes("andClauses.push(NEEDS_CALL_MATCH);"));
    assert.ok(q.includes("{ $nor: [NEEDS_CALL_MATCH] },"));
    assert.ok(q.includes("{ $not: [NEEDS_CALL_EXPR] },"));
    assert.ok(q.includes("needsCallCount: Number(kpiRaw.needsCallCount || 0),"));
    assert.ok(q.includes("needsCall: needsCallConfirmation({"));
  });

  test("rows show call buttons instead of a bare Confirm for orders that need a call", async () => {
    const row = await read("src/app/admin/orders/_components/order-row.tsx");
    assert.equal(row.split('{order.status === "pending" && !order.needsCall && (').length - 1, 2);
    assert.ok(row.includes("<CallActions order={order} state={state} compact />"));
    assert.ok(row.includes("<CallActions order={order} state={state} />"));
    const pills = await read("src/app/admin/orders/_components/status-filter-pills.tsx");
    assert.ok(pills.includes('{ key: "needs_call", label: "Needs Call" }'));
    const route = await read("src/app/api/admin/orders/[id]/call/route.ts");
    assert.ok(route.includes('outcome: z.enum(["confirmed", "no_answer"])'));
    assert.ok(route.includes("withAdminRoute"), "admin-only");
  });

  test("an order waiting for its call shows Needs call and Call first, not Confirmed and Send to Steadfast", async () => {
    const row = await read("src/app/admin/orders/_components/order-row.tsx");
    assert.ok(row.includes("const awaitingCall = Boolean(order.needsCall);"));
    assert.ok(row.includes(': "Needs call"'), "status pill reads Needs call");
    assert.ok(row.includes(") : awaitingCall ? ("), "desktop shows Call first instead of the booking button");
    assert.ok(row.includes("!(awaitingCall && !hasCourier)"), "mobile hides the booking button too");
    assert.ok(!/Â|â€/.test(row), "no garbled characters");
  });
});
