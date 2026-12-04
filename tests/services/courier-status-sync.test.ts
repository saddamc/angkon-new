/**
 * Courier status updates (audit M-2, M-3).
 *
 * M-2: the Steadfast webhook applied the status in its body directly, as if
 * the courier API had confirmed it, so a webhook saying "delivered" marked a
 * COD order paid and committed stock. Statuses with money or stock effects
 * (delivered, partial_delivered, returned) are now applied only after the
 * courier API confirms them; other statuses from the body are applied as
 * unverified.
 *
 * M-3: applyCourierStatus read the shipment, changed it and saved it, so the
 * webhook, its background re-fetch and the cron could apply one transition
 * (and its order/stock side effects) twice. The status is now changed with a
 * compare-and-set on the previous status; the loser does nothing more.
 *
 * Models and the rate-limit store are stubbed; nothing contacts a database or
 * Steadfast.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { Shipment } from "../../src/models/Shipment.ts";
import { Order } from "../../src/models/Order.ts";
import { CourierLog } from "../../src/models/CourierLog.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import { applyCourierStatus } from "../../src/server/courier/core/sync.ts";
import * as webhookRoute from "../../src/app/api/webhooks/steadfast/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const SHIPMENT_ID = "65a1b2c3d4e5f60718293a4b";
const ORDER_ID = "65a1b2c3d4e5f60718293a4c";
const TOKEN = "steadfast_webhook_test_token_0123456789";

function shipmentDoc(status: string, extra: Record<string, unknown> = {}) {
  return new Shipment({
    _id: SHIPMENT_ID,
    orderId: ORDER_ID,
    orderNumber: "ANG-1001",
    provider: "steadfast",
    status,
    consignmentId: "CID-1",
    trackingCode: "TRK-1",
    codAmount: 1500,
    recipientName: "R",
    recipientPhone: "01712345678",
    recipientAddress: "Dhaka",
    idempotencyKey: "k1",
    mode: "mock",
    isMock: true,
    ...extra,
  });
}

let restore: () => void;
const savedToken = process.env.STEADFAST_WEBHOOK_TOKEN;
beforeEach(() => {
  restore = useFakeConnection();
  process.env.STEADFAST_WEBHOOK_TOKEN = TOKEN;
});
afterEach(() => {
  restore();
  if (savedToken === undefined) delete process.env.STEADFAST_WEBHOOK_TOKEN;
  else process.env.STEADFAST_WEBHOOK_TOKEN = savedToken;
});

function stubWorld(t: test.TestContext, opts: { casWins?: boolean; order?: Record<string, unknown> | null } = {}) {
  const casWins = opts.casWins ?? true;
  const shipmentUpdate = t.mock.method(Shipment, "updateOne", (() =>
    Promise.resolve({ matchedCount: casWins ? 1 : 0, modifiedCount: casWins ? 1 : 0 })) as never);
  const orderFind = t.mock.method(Order, "findById", (() =>
    query(opts.order === undefined ? { _id: ORDER_ID, orderStatus: "ready_to_ship", paymentStatus: "unpaid" } : opts.order)) as never);
  const orderUpdate = t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
  t.mock.method(CourierLog, "create", (() => Promise.resolve({})) as never);
  t.mock.method(Shipment.prototype, "save", function (this: unknown) {
    return Promise.resolve(this);
  } as never);
  t.mock.method(console, "warn", () => {});
  return { shipmentUpdate, orderFind, orderUpdate };
}

describe("applyCourierStatus compare-and-set (M-3)", () => {
  test("an accepted transition changes the status only if it is still the previous one", async (t) => {
    const { shipmentUpdate, orderUpdate } = stubWorld(t);
    const shipment = shipmentDoc("booked");
    const result = await applyCourierStatus(shipment, "in_transit", { status: "in_transit" }, "in_transit");
    assert.equal(result.changed, true);
    const [filter, update] = shipmentUpdate.mock.calls[0].arguments as [any, any];
    assert.deepEqual({ _id: String(filter._id), status: filter.status }, { _id: SHIPMENT_ID, status: "booked" });
    assert.equal(update.$set.status, "in_transit");
    assert.equal(update.$push.events.status, "in_transit");
    assert.equal(shipment.status, "in_transit");
    assert.equal((orderUpdate.mock.calls[0].arguments[1] as any).$set.orderStatus, "shipped");
  });

  test("when another update won the race, no order or stock change follows", async (t) => {
    const { orderFind, orderUpdate } = stubWorld(t, { casWins: false });
    const result = await applyCourierStatus(shipmentDoc("out_for_delivery"), "delivered", {}, "delivered");
    assert.equal(result.changed, false);
    assert.equal(result.reason, "concurrent_update");
    assert.equal(orderFind.mock.callCount(), 0);
    assert.equal(orderUpdate.mock.callCount(), 0);
  });
});

describe("Steadfast webhook (M-2)", () => {
  function hook(body: Record<string, unknown>) {
    return new NextRequest("http://localhost/api/webhooks/steadfast", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", "user-agent": "node-test" },
      body: JSON.stringify(body),
    });
  }

  function stubHook(t: test.TestContext, shipment: ReturnType<typeof shipmentDoc>) {
    t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
      Promise.resolve({ count: 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 60_000) })) as never);
    t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never);
    t.mock.method(Shipment, "findOne", (() => Promise.resolve(shipment)) as never);
    // The background re-check reloads the shipment; returning null ends it.
    t.mock.method(Shipment, "findById", (() => Promise.resolve(null)) as never);
    t.mock.method(console, "error", () => {});
    return stubWorld(t);
  }

  /** Lets the background re-check finish before the stubs are removed. */
  const settle = () => new Promise((r) => setTimeout(r, 50));

  test("a 'delivered' body does not mark the order paid until Steadfast confirms it", async (t) => {
    const { shipmentUpdate, orderUpdate } = stubHook(t, shipmentDoc("out_for_delivery"));
    const res = await webhookRoute.POST(hook({ consignment_id: "CID-1", status: "delivered" }));
    const data = await res.json();
    await settle();
    assert.equal(res.status, 200);
    assert.equal(data.deferred, true);
    assert.equal(shipmentUpdate.mock.callCount(), 0);
    assert.equal(orderUpdate.mock.callCount(), 0);
  });

  test("a 'returned' body does not release stock until Steadfast confirms it", async (t) => {
    const { shipmentUpdate } = stubHook(t, shipmentDoc("in_transit"));
    const res = await webhookRoute.POST(hook({ consignment_id: "CID-1", status: "returned" }));
    const data = await res.json();
    await settle();
    assert.equal(data.deferred, true);
    assert.equal(shipmentUpdate.mock.callCount(), 0);
  });

  test("an in-transit body is applied at once", async (t) => {
    const { shipmentUpdate } = stubHook(t, shipmentDoc("booked"));
    const res = await webhookRoute.POST(hook({ consignment_id: "CID-1", status: "in_transit" }));
    const data = await res.json();
    await settle();
    assert.equal(res.status, 200);
    assert.equal(data.changed, true);
    assert.equal(shipmentUpdate.mock.callCount(), 1);
  });

  test("a body cannot revive a cancelled shipment; only a courier-verified sync can", async (t) => {
    const { shipmentUpdate } = stubHook(t, shipmentDoc("cancelled"));
    const res = await webhookRoute.POST(hook({ consignment_id: "CID-1", status: "in_transit" }));
    const data = await res.json();
    await settle();
    assert.equal(data.rejected, true);
    assert.equal(shipmentUpdate.mock.callCount(), 0);
  });

  test("a wrong token is still refused", async (t) => {
    stubHook(t, shipmentDoc("booked"));
    const res = await webhookRoute.POST(
      new NextRequest("http://localhost/api/webhooks/steadfast", {
        method: "POST",
        headers: { authorization: "Bearer wrong", "content-type": "application/json" },
        body: JSON.stringify({ consignment_id: "CID-1", status: "delivered" }),
      })
    );
    assert.equal(res.status, 401);
  });
});

describe("applyCourierStatus leaves no pending changes (M-3)", () => {
  test("a later save() of the same document does not write the transition again", async (t) => {
    stubWorld(t, { order: null });
    const shipment = shipmentDoc("booked");
    (shipment as any).$__reset?.(); // as if loaded from the database
    await applyCourierStatus(shipment, "in_transit", {}, "in_transit");
    assert.equal(shipment.isModified("status"), false);
    assert.equal(shipment.isModified("events"), false);
    assert.equal(shipment.events.at(-1)?.status, "in_transit");
  });
});
