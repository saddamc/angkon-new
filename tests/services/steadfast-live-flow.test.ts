/**
 * Steadfast flow fixes (2026-12-31), checked against the answers of the real API:
 *  - an unknown invoice answers 401, and ten 401s in five minutes lock the
 *    account for an hour, so a new booking must not look the invoice up first;
 *  - /status_by_invoice has no consignment id, so a booking whose answer was
 *    lost is found through /parcel_states/in_review or /trackings_by_invoice;
 *  - there is no "in transit" status: movement is only in the tracking history;
 *  - "cancelled" after pickup means the parcel is on its way back;
 *  - *_approval_pending is the rider's word, not a settled result.
 *
 * fetch and the models are stubbed; nothing contacts Steadfast or a database.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { CourierLog } from "../../src/models/CourierLog.ts";
import { Order } from "../../src/models/Order.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import { Settings } from "../../src/models/Settings.ts";
import { Shipment } from "../../src/models/Shipment.ts";
import { tryAutoBookOnConfirm } from "../../src/server/courier/core/auto-book.ts";
import { courierService } from "../../src/server/courier/core/courier-service.ts";
import { applyCourierStatus } from "../../src/server/courier/core/sync.ts";
import { mockSteadfastProvider } from "../../src/server/courier/mock/steadfast.ts";
import { steadfastAdapter } from "../../src/server/courier/providers/steadfast/adapter.ts";
import { evaluateShipmentTransition, mapSteadfastStatus } from "../../src/server/courier/providers/steadfast/utils.ts";
import { getTrackView } from "../../src/lib/courier/track-view.ts";
import * as trackRoute from "../../src/app/api/orders/track/route.ts";
import * as webhookRoute from "../../src/app/api/webhooks/steadfast/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const ORDER_ID = "65a1b2c3d4e5f60718293a4c";
const SHIPMENT_ID = "65a1b2c3d4e5f60718293a4b";
const TOKEN = "steadfast_webhook_test_token_0123456789";
const ENV = {
  STEADFAST_API_KEY: "test-key",
  STEADFAST_SECRET_KEY: "test-secret",
  STEADFAST_BASE_URL: "https://steadfast.test/api/v1",
  STEADFAST_WEBHOOK_TOKEN: TOKEN,
};
const saved: Record<string, string | undefined> = {};
let restoreDb: () => void;

beforeEach(() => {
  restoreDb = useFakeConnection();
  for (const [key, value] of Object.entries(ENV)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
});
afterEach(() => {
  restoreDb();
  for (const key of Object.keys(ENV)) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

type Reply = { status?: number; body?: unknown } | Error;

/** Answers by "METHOD /path"; an address without an answer fails the test. */
function stubApi(t: test.TestContext, replies: Record<string, Reply>) {
  const calls: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", (async (url: string, init: RequestInit) => {
    const path = String(url).replace(ENV.STEADFAST_BASE_URL, "").split("?")[0];
    const key = `${init.method} ${path}`;
    calls.push(key);
    if (init.body) bodies.push(JSON.parse(String(init.body)));
    const reply = replies[key];
    if (!reply) throw new Error(`unexpected call: ${key}`);
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  }) as never);
  return { calls, bodies };
}

const timeout = () => Object.assign(new Error("aborted"), { name: "AbortError" });
const PARCEL = {
  recipientName: "Rahima",
  recipientPhone: "01712345678",
  recipientAddress: "House 1, Road 2, Dhaka",
  codAmount: 1500,
};
const inReview = (parcels: Record<string, unknown>[]) => ({ body: { status: 200, state: "in_review", data: parcels } });

describe("booking", () => {
  test("a new booking is one call, with no lookup that Steadfast would answer 401", async (t) => {
    const { calls } = stubApi(t, {
      "POST /create_order": {
        body: { status: 200, consignment: { consignment_id: 11, tracking_code: "TRK11", status: "in_review" } },
      },
    });
    const result = await steadfastAdapter.createShipment({ orderNumber: "PS-1", ...PARCEL });
    assert.equal(result.ok, true);
    assert.deepEqual(calls, ["POST /create_order"]);
  });

  test("a parcel booked before the answer was lost is found and linked", async (t) => {
    stubApi(t, {
      "POST /create_order": timeout(),
      "GET /parcel_states/in_review": inReview([
        { consignment_id: 98, invoice: "PS-9", tracking_code: "TRK98", cod_amount: 10, status: "in_review" },
        { consignment_id: 99, invoice: "PS-1", tracking_code: "TRK99", cod_amount: 1500, status: "in_review" },
      ]),
    });
    const result = await steadfastAdapter.createShipment({ orderNumber: "PS-1", ...PARCEL });
    assert.ok(result.ok);
    assert.equal(result.consignmentId, "99");
    assert.equal(result.trackingCode, "TRK99");
  });

  test("a dropped connection is recovered like a timeout", async (t) => {
    stubApi(t, {
      "POST /create_order": new TypeError("fetch failed"),
      "GET /parcel_states/in_review": inReview([
        { consignment_id: 99, invoice: "PS-1", tracking_code: "TRK99", cod_amount: 1500, status: "in_review" },
      ]),
    });
    assert.equal((await steadfastAdapter.createShipment({ orderNumber: "PS-1", ...PARCEL })).ok, true);
  });

  test("a refused repeat of an already approved parcel is linked through its history", async (t) => {
    stubApi(t, {
      "POST /create_order": { status: 422, body: { errors: { invoice: ["The invoice has already been taken."] } } },
      "GET /parcel_states/in_review": inReview([]),
      "GET /trackings_by_invoice/PS-1": {
        body: { status: 200, tracking: [{ consignment_id: 77, tracking_type: 1, text: "Consignment created" }] },
      },
    });
    const result = await steadfastAdapter.createShipment({ orderNumber: "PS-1", ...PARCEL });
    assert.ok(result.ok);
    assert.equal(result.consignmentId, "77");
  });

  test("a timeout with no parcel found makes no 401 lookup and says a retry is safe", async (t) => {
    const { calls } = stubApi(t, {
      "POST /create_order": timeout(),
      "GET /parcel_states/in_review": inReview([]),
    });
    const result = await steadfastAdapter.createShipment({ orderNumber: "PS-1", ...PARCEL });
    assert.ok(!result.ok);
    assert.equal(result.error.code, "timeout");
    assert.match(result.error.message, /book again/i);
    assert.ok(!calls.some((call) => call.includes("by_invoice")));
  });

  test("a found parcel with another COD amount is not linked silently", async (t) => {
    stubApi(t, {
      "POST /create_order": timeout(),
      "GET /parcel_states/in_review": inReview([
        { consignment_id: 99, invoice: "PS-1", tracking_code: "TRK99", cod_amount: 900, status: "in_review" },
      ]),
    });
    const result = await steadfastAdapter.createShipment({ orderNumber: "PS-1", ...PARCEL });
    assert.ok(!result.ok);
    assert.match(result.error.message, /900/);
    assert.match(result.error.message, /1,?500/);
  });
});

describe("status", () => {
  const statusOf = (raw: string) => ({ body: { status: 200, delivery_status: raw } });

  test("the rider's word is not a settled result", () => {
    assert.equal(mapSteadfastStatus("delivered_approval_pending"), "out_for_delivery");
    assert.equal(mapSteadfastStatus("partial_delivered_approval_pending"), "out_for_delivery");
    assert.equal(mapSteadfastStatus("cancelled_approval_pending"), "delivery_failed");
  });

  test("a lost or damaged parcel needs attention, it was not removed in the portal", () => {
    assert.equal(mapSteadfastStatus("exceptional"), "delivery_failed");
  });

  test("return steps are read in both spellings", () => {
    assert.equal(mapSteadfastStatus("cancelled_return_proccessing"), "return_initiated");
    assert.equal(mapSteadfastStatus("cancelled_return_processing"), "return_initiated");
    assert.equal(mapSteadfastStatus("cancelled_return_rider_assigned"), "return_initiated");
    assert.equal(mapSteadfastStatus("cancelled_return_received"), "returned");
    assert.equal(mapSteadfastStatus("partial_delivered_return_received"), "partial_delivered");
  });

  test("a pending parcel that a hub received is in transit", async (t) => {
    stubApi(t, {
      "GET /status_by_cid/5": statusOf("pending"),
      "GET /trackings_by_invoice/PS-1": {
        body: {
          status: 200,
          tracking: [
            { consignment_id: 5, tracking_type: 1, text: "Consignment created by Sender(API)." },
            { consignment_id: 5, tracking_type: 2, text: "Parcel received at Dhanmondi hub." },
          ],
        },
      },
    });
    const result = await steadfastAdapter.getStatus({ consignmentId: "5", invoice: "PS-1" });
    assert.equal(result.status, "in_transit");
  });

  test("a pending parcel that was only created or edited still waits for pickup", async (t) => {
    stubApi(t, {
      "GET /status_by_cid/5": statusOf("pending"),
      "GET /trackings_by_invoice/PS-1": {
        body: {
          status: 200,
          tracking: [
            { consignment_id: 5, tracking_type: 1, text: "Consignment created by Sender(API)." },
            { consignment_id: 5, tracking_type: 3, text: "Consignment updated by Sender." },
          ],
        },
      },
    });
    const result = await steadfastAdapter.getStatus({ consignmentId: "5", invoice: "PS-1" });
    assert.equal(result.status, "pickup_pending");
  });

  test("a cancelled parcel reports how far its return has got", async (t) => {
    stubApi(t, {
      "GET /status_by_cid/5": statusOf("cancelled"),
      "GET /status_with_return_status_by_cid/5": statusOf("cancelled_return_received"),
    });
    const result = await steadfastAdapter.getStatus({ consignmentId: "5", invoice: "PS-1" });
    assert.equal(result.status, "returned");
  });

  const history = (...texts: string[]) => ({
    body: { status: 200, tracking: texts.map((text) => ({ consignment_id: 5, tracking_type: 2, text })) },
  });

  test("a cancelled parcel that a hub had is on its way back", async (t) => {
    stubApi(t, {
      "GET /status_by_cid/5": statusOf("cancelled"),
      "GET /status_with_return_status_by_cid/5": statusOf("cancelled"),
      "GET /trackings_by_invoice/PS-1": history("Consignment created by Sender(API).", "Parcel received at Dhanmondi hub."),
    });
    const result = await steadfastAdapter.getStatus({ consignmentId: "5", invoice: "PS-1" });
    assert.equal(result.status, "return_initiated");
  });

  test("a cancelled parcel that never moved is just cancelled", async (t) => {
    stubApi(t, {
      "GET /status_by_cid/5": statusOf("cancelled"),
      "GET /status_with_return_status_by_cid/5": statusOf("cancelled"),
      "GET /trackings_by_invoice/PS-1": history("Consignment created by Sender(API)."),
    });
    const result = await steadfastAdapter.getStatus({ consignmentId: "5", invoice: "PS-1" });
    assert.equal(result.status, "cancelled");
  });

  test("a parcel with no known invoice is not looked up by invoice", async (t) => {
    const { calls } = stubApi(t, { "GET /status_by_cid/5": statusOf("pending") });
    const result = await steadfastAdapter.getStatus({ consignmentId: "5" });
    assert.equal(result.status, "pickup_pending");
    assert.deepEqual(calls, ["GET /status_by_cid/5"]);
  });

  test("a delivery claim that Steadfast reverses goes back to in transit", () => {
    const verified = evaluateShipmentTransition("out_for_delivery", "in_transit", { isCourierVerifiedSync: true });
    assert.equal(verified.allowed, true);
    assert.equal(evaluateShipmentTransition("out_for_delivery", "in_transit").allowed, false);
  });
});

function shipmentDoc(status: string, extra: Record<string, unknown> = {}) {
  return new Shipment({
    _id: SHIPMENT_ID,
    orderId: ORDER_ID,
    orderNumber: "PS-1",
    provider: "steadfast",
    status,
    consignmentId: "5",
    trackingCode: "TRK5",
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

function stubWorld(t: test.TestContext, order: Record<string, unknown> = {}) {
  const shipmentUpdate = t.mock.method(Shipment, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
  t.mock.method(Order, "findById", (() =>
    query({ _id: ORDER_ID, orderStatus: "shipped", paymentMethod: "cod", paymentStatus: "pending", total: 1500, paidAmount: 0, ...order })) as never);
  t.mock.method(Order, "findOneAndUpdate", (() => Promise.resolve(null)) as never);
  const orderUpdate = t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
  t.mock.method(CourierLog, "create", (() => Promise.resolve({})) as never);
  t.mock.method(Shipment.prototype, "save", function (this: unknown) {
    return Promise.resolve(this);
  } as never);
  t.mock.method(console, "warn", () => {});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { shipmentUpdate, orderSet: () => (orderUpdate.mock.calls[0]?.arguments as any[])?.[1]?.$set ?? {} };
}

describe("order effects", () => {
  test("a parcel cancelled after pickup is coming back, not ready to ship", async (t) => {
    const world = stubWorld(t);
    await applyCourierStatus(shipmentDoc("in_transit"), "cancelled", {}, "cancelled");
    const set = world.orderSet();
    assert.equal(set.shipmentStatus, "return_initiated");
    assert.equal(set.orderStatus, "returned");
    assert.equal(set.codSettlementStatus, "none");
  });

  test("a parcel cancelled before pickup stays cancelled", async (t) => {
    const world = stubWorld(t, { orderStatus: "ready_to_ship" });
    await applyCourierStatus(shipmentDoc("in_review"), "cancelled", {}, "cancelled");
    assert.equal(world.orderSet().shipmentStatus, "cancelled");
    assert.equal(world.orderSet().orderStatus, undefined);
  });

  test("a partial delivery does not claim the full COD", async (t) => {
    const world = stubWorld(t);
    await applyCourierStatus(shipmentDoc("in_transit"), "partial_delivered", {}, "partial_delivered");
    const set = world.orderSet();
    assert.equal(set.orderStatus, "delivered");
    assert.equal(set.paymentStatus, undefined);
    assert.equal(set.collectedCodAmount, undefined);
  });

  test("a partial delivery records what the rider collected when Steadfast says it", async (t) => {
    const world = stubWorld(t);
    await applyCourierStatus(shipmentDoc("in_transit"), "partial_delivered", {}, "partial_delivered", {
      collectedCodAmount: 600,
    });
    const set = world.orderSet();
    assert.equal(set.collectedCodAmount, 600);
    assert.equal(set.paidAmount, 600);
    assert.equal(set.paymentStatus, "partially_paid");
    assert.equal(set.codSettlementStatus, "collected");
  });

  test("a full delivery still marks the COD paid", async (t) => {
    const world = stubWorld(t);
    await applyCourierStatus(shipmentDoc("in_transit"), "delivered", {}, "delivered");
    assert.equal(world.orderSet().paymentStatus, "paid");
    assert.equal(world.orderSet().collectedCodAmount, 1500);
  });
});

describe("webhook", () => {
  const settle = () => new Promise((r) => setTimeout(r, 50));
  function stubHook(t: test.TestContext, shipment: unknown, fresh: { status: string; rawStatus: string }) {
    t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
      Promise.resolve({ count: 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 60_000) })) as never);
    t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never);
    const findOne = t.mock.method(Shipment, "findOne", (() => query(shipment)) as never);
    t.mock.method(Shipment, "findById", (() => Promise.resolve(shipment)) as never);
    t.mock.method(mockSteadfastProvider, "getStatus", (async () => ({ ok: true, ...fresh, raw: {} })) as never);
    return { findOne, ...stubWorld(t) };
  }
  const post = async (body: Record<string, unknown>) => {
    const res = await webhookRoute.POST(
      new NextRequest("http://localhost/api/webhooks/steadfast", {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    );
    const data = await res.json();
    await settle();
    return { status: res.status, data };
  };

  test("a tracking update is not read as 'pending'; the status comes from the API", async (t) => {
    const world = stubHook(t, shipmentDoc("delivery_failed"), { status: "in_transit", rawStatus: "pending" });
    const { data } = await post({
      notification_type: "tracking_update",
      consignment_id: 5,
      invoice: "PS-1",
      tracking_message: "Parcel received at Dhanmondi hub.",
    });
    assert.equal(data.deferred, true);
    assert.equal(world.shipmentUpdate.mock.callCount(), 1);
    assert.equal(world.orderSet().shipmentStatus, "in_transit");
  });

  test("an event about the account, not a parcel, is accepted and ignored", async (t) => {
    stubHook(t, null, { status: "in_transit", rawStatus: "pending" });
    const { status, data } = await post({ notification_type: "payment_request", payment_id: 3 });
    assert.equal(status, 200);
    assert.equal(data.ignored, true);
  });

  test("a confirmed partial delivery uses the amount in the event", async (t) => {
    const world = stubHook(t, shipmentDoc("in_transit"), { status: "partial_delivered", rawStatus: "partial_delivered" });
    await post({ notification_type: "delivery_status", consignment_id: 5, invoice: "PS-1", status: "partial_delivered", cod_amount: "600.00" });
    assert.equal(world.orderSet().collectedCodAmount, 600);
  });

  test("a cancelled body waits for the API", async (t) => {
    const world = stubHook(t, shipmentDoc("in_transit"), { status: "returned", rawStatus: "cancelled_return_received" });
    const { data } = await post({ notification_type: "delivery_status", consignment_id: 5, status: "cancelled" });
    assert.equal(data.deferred, true);
    assert.equal(world.orderSet().shipmentStatus, "returned");
  });

  test("a parcel whose booking was never saved is left for the retry to link", async (t) => {
    const world = stubHook(t, shipmentDoc("failed", { consignmentId: undefined, trackingCode: undefined }), { status: "in_transit", rawStatus: "pending" });
    const { data } = await post({ notification_type: "delivery_status", consignment_id: 5, invoice: "PS-1", status: "pending" });
    assert.equal(data.ignored, true);
    assert.equal(world.shipmentUpdate.mock.callCount(), 0);
  });
});

describe("booking service", () => {
  const settings = (value: Record<string, unknown>) => query({ value });

  test("booking again after a cancelled parcel uses a new invoice", async (t) => {
    t.mock.method(Settings, "findOne", (() => settings({ autoBookOnConfirm: true })) as never);
    const order = {
      _id: ORDER_ID,
      orderNumber: "PS-1",
      orderStatus: "processing",
      paymentMethod: "cod",
      paymentStatus: "pending",
      total: 1500,
      paidAmount: 0,
      items: [{ productId: 1, name: "Kurti", price: 1500, quantity: 1 }],
      callConfirmation: { status: "confirmed" },
      customer: { fullName: "Rahima", phone: "01712345678", address: "House 1, Road 2", city: "Dhaka", district: "Dhaka" },
    };
    t.mock.method(Order, "findOne", (() => query(order)) as never);
    t.mock.method(Order, "findOneAndUpdate", (() => query(order)) as never);
    t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    t.mock.method(Shipment, "findOne", (() => query(null)) as never);
    t.mock.method(Shipment, "countDocuments", (() => Promise.resolve(1)) as never);
    const create = t.mock.method(Shipment, "create", ((doc: Record<string, unknown>) => Promise.resolve(new Shipment(doc))) as never);
    t.mock.method(Shipment.prototype, "save", function (this: unknown) {
      return Promise.resolve(this);
    } as never);
    t.mock.method(CourierLog, "create", (() => Promise.resolve({})) as never);
    t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
    const book = t.mock.method(mockSteadfastProvider, "createShipment", (async () => ({
      ok: true, consignmentId: "6", trackingCode: "TRK6", status: "in_review", deliveryCharge: null, raw: {},
    })) as never);
    const result = await courierService.bookShipment({
      orderIdOrNumber: "PS-1", actor: "admin", tenantId: "t", ip: "", userAgent: "",
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal((book.mock.calls[0].arguments as any[])[0].invoice, "PS-1-R2");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal((create.mock.calls[0].arguments as any[])[0].invoice, "PS-1-R2");
  });

  test("turning auto-book on is the confirmation a live booking needs", async (t) => {
    t.mock.method(Settings, "findOne", (() => settings({ autoBookOnConfirm: true })) as never);
    t.mock.method(Shipment, "findOne", (() => query(null)) as never);
    t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
    const book = t.mock.method(courierService, "bookShipment", (async () => ({ ok: false, status: 1, code: "x", error: "x" })) as never);
    await tryAutoBookOnConfirm({ _id: ORDER_ID, orderNumber: "PS-1" } as never);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal((book.mock.calls[0].arguments as any[])[0].confirmLiveBooking, true);
  });
});

describe("track page", () => {
  test("cancelled and returned orders say so instead of showing progress", () => {
    assert.equal(getTrackView({ orderStatus: "cancelled" }).notice?.title, "Order cancelled");
    assert.equal(getTrackView({ orderStatus: "cancelled" }).stage, 0);
    assert.equal(getTrackView({ orderStatus: "returned", shipmentStatus: "return_initiated" }).notice?.title, "Parcel returned");
    assert.equal(getTrackView({ orderStatus: "returned" }).stage, 0);
  });

  test("each step follows the parcel", () => {
    assert.equal(getTrackView({ orderStatus: "pending" }).stage, 1);
    assert.equal(getTrackView({ orderStatus: "ready_to_ship", shipmentStatus: "in_review" }).stage, 2);
    assert.equal(getTrackView({ orderStatus: "shipped", shipmentStatus: "in_transit" }).stage, 3);
    assert.equal(getTrackView({ orderStatus: "delivered", shipmentStatus: "delivered" }).stage, 4);
    assert.equal(getTrackView({ orderStatus: "delivered", shipmentStatus: "delivered" }).notice, null);
  });

  test("a partial delivery and a held parcel are explained", () => {
    assert.equal(getTrackView({ orderStatus: "delivered", shipmentStatus: "partial_delivered" }).notice?.title, "Partly delivered");
    assert.equal(getTrackView({ orderStatus: "ready_to_ship", shipmentStatus: "delivery_failed" }).notice?.title, "Delivery on hold");
  });

  async function track(t: test.TestContext, order: Record<string, unknown>) {
    t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
      Promise.resolve({ count: 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 60_000) })) as never);
    t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never);
    t.mock.method(Order, "findOne", (() =>
      query({ orderNumber: "PS-1", total: 1500, paymentStatus: "pending", items: [], customer: { phone: "01712345678", fullName: "Rahima", city: "Sylhet" }, ...order })) as never);
    const res = await trackRoute.GET(
      new NextRequest("http://localhost/api/orders/track?orderNumber=PS-1&phone=01712345678"),
      { params: Promise.resolve({}) } as never
    );
    return (await res.json()).tracking;
  }

  test("the destination is the customer's city", async (t) => {
    assert.equal((await track(t, { orderStatus: "confirmed" })).recipient.city, "Sylhet");
  });

  test("a cancelled order has nothing to pay on delivery", async (t) => {
    assert.equal((await track(t, { orderStatus: "cancelled" })).financials.outstandingCod, 0);
  });
});
