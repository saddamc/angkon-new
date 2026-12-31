/**
 * Conditions a parcel must pass before it is sent to Steadfast (2026-12-31).
 * A wrong parcel costs a delivery charge, so anything doubtful is stopped with
 * the reason, before the courier is contacted.
 *
 * The models and the courier are stubbed; nothing contacts Steadfast or a database.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { CourierLog } from "../../src/models/CourierLog.ts";
import { Order } from "../../src/models/Order.ts";
import { Product } from "../../src/models/Product.ts";
import { Settings } from "../../src/models/Settings.ts";
import { Shipment } from "../../src/models/Shipment.ts";
import { checkParcel, checkRecipient } from "../../src/server/courier/core/parcel-check.ts";
import { tryAutoBookOnConfirm } from "../../src/server/courier/core/auto-book.ts";
import { courierService } from "../../src/server/courier/core/courier-service.ts";
import { mockSteadfastProvider } from "../../src/server/courier/mock/steadfast.ts";
import { steadfastAdapter } from "../../src/server/courier/providers/steadfast/adapter.ts";
import { invalidateCourierSettingsCache } from "../../src/server/courier/settings.ts";
import { getOrderShipmentView } from "../../src/server/orders/services/order-shipment.service.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const ORDER_ID = "65a1b2c3d4e5f60718293a4c";
const CUSTOMER = {
  fullName: "Rahima Begum",
  phone: "01712345678",
  address: "House 1, Road 2",
  city: "Savar",
  district: "Dhaka",
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const makeOrder = (over: Record<string, unknown> = {}) => ({
  _id: ORDER_ID,
  orderNumber: "PS-1",
  orderStatus: "processing",
  paymentMethod: "cod",
  paymentStatus: "pending",
  subtotal: 1400,
  discount: 0,
  shippingFee: 100,
  total: 1500,
  paidAmount: 0,
  items: [{ productId: 1, name: "Kurti", price: 1400, quantity: 1 }],
  callConfirmation: { status: "confirmed" },
  customer: { ...CUSTOMER },
  ...over,
});

let restoreDb: () => void;
beforeEach(() => {
  restoreDb = useFakeConnection();
  invalidateCourierSettingsCache();
});
afterEach(() => {
  restoreDb();
  invalidateCourierSettingsCache();
});

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

describe("recipient details", () => {
  const check = (over: Record<string, unknown>) => codes(checkRecipient({ ...CUSTOMER, ...over }));

  test("a normal customer passes, in English or Bangla", () => {
    assert.deepEqual(check({}), []);
    assert.deepEqual(check({ fullName: "রহিমা", address: "বাড়ি ১২, রোড ৫", city: "মিরপুর", district: "ঢাকা" }), []);
    assert.deepEqual(check({ phone: "+880 1712-345678" }), []);
    assert.deepEqual(check({ address: "Mirpur 10" }), []);
  });

  test("a missing, made-up or too long name is stopped", () => {
    assert.deepEqual(check({ fullName: "" }), ["NAME_MISSING"]);
    assert.deepEqual(check({ fullName: "12" }), ["NAME_MISSING"]);
    for (const fullName of ["Test", "test order", "asdf", "N/A", "Guest"]) {
      assert.deepEqual(check({ fullName }), ["NAME_NOT_REAL"], fullName);
    }
    assert.deepEqual(check({ fullName: "Rahima ".repeat(20) }), ["NAME_TOO_LONG"]);
  });

  test("a wrong or made-up phone number is stopped", () => {
    assert.deepEqual(check({ phone: "0171234567" }), ["PHONE_INVALID"]);
    assert.deepEqual(check({ phone: "01212345678" }), ["PHONE_INVALID"]);
    assert.deepEqual(check({ phone: "" }), ["PHONE_INVALID"]);
    assert.deepEqual(check({ phone: "01711111111" }), ["PHONE_NOT_REAL"]);
  });

  test("an address the rider cannot find is stopped", () => {
    assert.deepEqual(check({ address: "" }), ["ADDRESS_MISSING"]);
    assert.deepEqual(check({ address: "12/3" }), ["ADDRESS_MISSING"]);
    assert.deepEqual(check({ address: "Dhaka", city: "Dhaka" }), ["ADDRESS_ONLY_CITY"]);
    assert.deepEqual(check({ address: "Savar, Dhaka, Bangladesh" }), ["ADDRESS_ONLY_CITY"]);
    assert.deepEqual(check({ address: "test address" }), ["ADDRESS_NOT_REAL"]);
    assert.deepEqual(check({ city: "", district: "" }), ["CITY_MISSING"]);
  });

  test("an address longer than Steadfast keeps is stopped, not cut", () => {
    assert.deepEqual(check({ address: "House 1, Road 2, ".repeat(18) }), []);
    assert.deepEqual(check({ address: "House 1, Road 2, ".repeat(40) }), ["ADDRESS_TOO_LONG"]);
  });

  test("every problem is reported at once", () => {
    assert.deepEqual(check({ fullName: "", phone: "1", address: "" }), ["NAME_MISSING", "PHONE_INVALID", "ADDRESS_MISSING"]);
  });
});

describe("order details", () => {
  const check = (over: Record<string, unknown>) => codes(checkParcel(makeOrder(over) as Any));

  test("a correct order passes, with cash, an advance, or paid online", () => {
    assert.deepEqual(check({}), []);
    assert.deepEqual(check({ paidAmount: 500, paymentStatus: "partially_paid" }), []);
    assert.deepEqual(check({ paidAmount: 1500, paymentStatus: "paid", paymentMethod: "sslcommerz" }), []);
    assert.deepEqual(check({ discount: 200, total: 1300 }), []);
    // Older orders were marked paid without an amount.
    assert.deepEqual(check({ paidAmount: undefined, paymentStatus: "paid" }), []);
  });

  test("an order the customer asked to cancel is stopped until it is answered", () => {
    assert.deepEqual(check({ cancellationRequest: { status: "requested" } }), ["CANCELLATION_REQUESTED"]);
    assert.deepEqual(check({ cancellationRequest: { status: "rejected" } }), []);
  });

  test("an order without products is stopped", () => {
    assert.deepEqual(check({ items: [] }), ["ITEMS_MISSING"]);
    assert.deepEqual(check({ items: [{ name: "Kurti", price: 1400, quantity: 0 }] }), ["ITEM_QUANTITY_INVALID"]);
  });

  test("a total that is not a number, or does not add up, is stopped", () => {
    assert.deepEqual(check({ total: NaN }), ["TOTAL_INVALID"]);
    assert.deepEqual(check({ total: -5 }), ["TOTAL_INVALID"]);
    assert.deepEqual(check({ total: 150 }), ["TOTAL_MISMATCH"]);
    assert.deepEqual(check({ total: 15000 }), ["TOTAL_MISMATCH"]);
  });

  test("a payment that contradicts the order is stopped", () => {
    // Marked paid with ৳20 received: the rider would collect nothing.
    assert.deepEqual(check({ paymentStatus: "paid", paidAmount: 20 }), ["PAYMENT_MISMATCH"]);
    // Marked part paid with no amount: the rider would ask for all of it again.
    assert.deepEqual(check({ paymentStatus: "partially_paid", paidAmount: 0 }), ["PAYMENT_MISMATCH"]);
    assert.deepEqual(check({ paidAmount: -100 }), ["PAYMENT_MISMATCH"]);
  });

  test("an order number Steadfast refuses is stopped", () => {
    assert.deepEqual(check({ orderNumber: "PS 1/2" }), ["INVOICE_INVALID"]);
  });
});

/** Stubs everything bookShipment touches and returns what it did. */
function stubBooking(
  t: test.TestContext,
  order: Record<string, unknown>,
  options: { claimed?: Record<string, unknown>; otherParcel?: Record<string, unknown> | null } = {}
) {
  t.mock.method(Settings, "findOne", (() => query({ value: { autoBookOnConfirm: true } })) as never);
  t.mock.method(Product, "find", (() => query([])) as never);
  t.mock.method(Order, "findOne", (() => query(order)) as never);
  const claim = t.mock.method(Order, "findOneAndUpdate", (() => query(options.claimed ?? order)) as never);
  const update = t.mock.method(Order, "updateOne", (() => Promise.resolve({ modifiedCount: 1 })) as never);
  t.mock.method(Shipment, "find", (() => query([])) as never);
  t.mock.method(Shipment, "findOne", ((filter: Any) =>
    query(filter.recipientPhone ? options.otherParcel ?? null : null)) as never);
  t.mock.method(Shipment, "countDocuments", (() => Promise.resolve(0)) as never);
  t.mock.method(Shipment, "create", ((doc: Any) => Promise.resolve(new Shipment(doc))) as never);
  t.mock.method(Shipment.prototype, "save", function (this: unknown) {
    return Promise.resolve(this);
  } as never);
  t.mock.method(CourierLog, "create", (() => Promise.resolve({})) as never);
  t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);
  const sent = t.mock.method(mockSteadfastProvider, "createShipment", (async () => ({
    ok: true, consignmentId: "6", trackingCode: "TRK6", status: "in_review", deliveryCharge: null, raw: {},
  })) as never);
  const sets = () => update.mock.calls.map((call) => (call.arguments as Any[])[1].$set ?? {});
  return { sent, claim, sets };
}
const book = (args: Record<string, unknown> = {}) =>
  courierService.bookShipment({
    orderIdOrNumber: "PS-1", actor: "admin", tenantId: "t", ip: "", userAgent: "", ...args,
  }) as Promise<Any>;

describe("booking stops before Steadfast", () => {
  test("a correct order is sent", async (t) => {
    const { sent } = stubBooking(t, makeOrder());
    const result = await book();
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(sent.mock.callCount(), 1);
  });

  test("a wrong order is not sent, and the answer names each problem", async (t) => {
    const { sent, claim } = stubBooking(t, makeOrder({ total: 150, customer: { ...CUSTOMER, address: "Dhaka", city: "Dhaka" } }));
    const result = await book();
    assert.equal(result.ok, false);
    assert.equal(result.status, 422);
    assert.equal(result.code, "PARCEL_NOT_READY");
    assert.deepEqual(codes(result.issues), ["ADDRESS_ONLY_CITY", "TOTAL_MISMATCH"]);
    assert.match(result.error, /^Not sent to Steadfast\./);
    assert.match(result.error, /1\. .*2\. /);
    assert.equal(sent.mock.callCount(), 0);
    assert.equal(claim.mock.callCount(), 0);
  });

  test("a wrong edit in the booking window is not saved on the order", async (t) => {
    const { sent, sets } = stubBooking(t, makeOrder());
    const result = await book({ recipient: { address: "Dhaka", city: "Dhaka" } });
    assert.equal(result.code, "PARCEL_NOT_READY");
    assert.deepEqual(sets(), []);
    assert.equal(sent.mock.callCount(), 0);
  });

  test("a correct edit is saved and sent in full", async (t) => {
    const address = "House 1, Road 2, near the old mosque, ".repeat(7).trim();
    const { sent, sets } = stubBooking(t, makeOrder());
    const result = await book({ recipient: { address } });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(sets()[0]["customer.address"], address);
    assert.ok((sent.mock.calls[0].arguments as Any[])[0].recipientAddress.startsWith(address));
  });

  test("an amount different from the one the admin saw is not sent", async (t) => {
    const { sent } = stubBooking(t, makeOrder());
    const result = await book({ expectedCodAmount: 1200 });
    assert.equal(result.code, "COD_CHANGED");
    assert.match(result.error, /1,?200/);
    assert.match(result.error, /1,?500/);
    assert.equal(sent.mock.callCount(), 0);
    assert.equal((await book({ expectedCodAmount: 1500 })).ok, true);
  });

  test("an order that changes while it is being booked is not sent", async (t) => {
    const { sent, sets } = stubBooking(t, makeOrder(), {
      claimed: makeOrder({ cancellationRequest: { status: "requested" } }),
    });
    const result = await book();
    assert.equal(result.code, "ORDER_CHANGED");
    assert.equal(sent.mock.callCount(), 0);
    assert.equal(sets().at(-1).shipmentBookingState, "not_booked");
  });

  test("a second parcel to the same phone needs a clear yes", async (t) => {
    const { sent } = stubBooking(t, makeOrder(), { otherParcel: { orderNumber: "PS-0", codAmount: 900 } });
    const result = await book();
    assert.equal(result.status, 409);
    assert.equal(result.code, "SECOND_PARCEL");
    assert.match(result.error, /PS-0/);
    assert.equal(sent.mock.callCount(), 0);
    assert.equal((await book({ confirmSecondParcel: true })).ok, true);
  });

  test("a courier note longer than Steadfast keeps is stopped", async (t) => {
    const { sent } = stubBooking(t, makeOrder());
    assert.deepEqual(codes((await book({ note: "x".repeat(481) })).issues), ["NOTE_TOO_LONG"]);
    assert.equal(sent.mock.callCount(), 0);
  });

  test("a refused automatic booking leaves the reason on the order", async (t) => {
    const order = makeOrder({ total: 150 });
    const { sent, sets } = stubBooking(t, order);
    const result = await tryAutoBookOnConfirm(order as never);
    assert.equal(result.booked, false);
    assert.equal(sent.mock.callCount(), 0);
    assert.match(sets().at(-1).courierBookingError, /Not sent to Steadfast/);
  });

  test("the booking window gets the problems before anything is sent", async (t) => {
    stubBooking(t, makeOrder({ total: 150 }), { otherParcel: { orderNumber: "PS-0", codAmount: 900 } });
    const { data } = (await getOrderShipmentView("PS-1")) as Any;
    assert.deepEqual(codes(data.bookingCheck.issues), ["TOTAL_MISMATCH"]);
    assert.match(data.bookingCheck.secondParcel, /PS-0/);
    assert.equal(data.recipient.city, "Savar");
  });
});

describe("last check in the Steadfast adapter", () => {
  const PARCEL = {
    orderNumber: "PS-1",
    recipientName: "Rahima",
    recipientPhone: "01712345678",
    recipientAddress: "House 1, Road 2, Dhaka",
    codAmount: 1500,
  };
  const ENV = { STEADFAST_API_KEY: "k", STEADFAST_SECRET_KEY: "s", STEADFAST_BASE_URL: "https://steadfast.test/api/v1" };
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const [key, value] of Object.entries(ENV)) {
      saved[key] = process.env[key];
      process.env[key] = value;
    }
  });
  afterEach(() => {
    for (const key of Object.keys(ENV)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  test("a broken amount is refused, never sent as ৳0", async (t) => {
    const fetched = t.mock.method(globalThis, "fetch", (async () => new Response("{}")) as never);
    for (const provider of [steadfastAdapter, mockSteadfastProvider]) {
      for (const codAmount of [NaN, -1, 1_000_001]) {
        const result = (await provider.createShipment({ ...PARCEL, codAmount })) as Any;
        assert.equal(result.error?.code, "validation", `${codAmount}`);
      }
      const noName = (await provider.createShipment({ ...PARCEL, recipientName: " " })) as Any;
      assert.equal(noName.error?.code, "validation");
    }
    assert.equal(fetched.mock.callCount(), 0);
  });

  const recover = async (t: test.TestContext, parcel: Record<string, unknown>) => {
    t.mock.method(globalThis, "fetch", (async (url: string) => {
      if (String(url).includes("/create_order")) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      return new Response(JSON.stringify({ status: 200, data: [{
        consignment_id: 99, invoice: "PS-1", tracking_code: "TRK99", cod_amount: 1500, status: "in_review", ...parcel,
      }] }));
    }) as never);
    return (await steadfastAdapter.createShipment(PARCEL)) as Any;
  };

  test("a parcel booked earlier with another phone or address is not linked", async (t) => {
    const phone = await recover(t, { recipient_phone: "01812345678", recipient_address: "House 1, Road 2, Dhaka" });
    assert.equal(phone.error?.code, "duplicate");
    assert.match(phone.error.message, /phone/);
    const address = await recover(t, { recipient_phone: "01712345678", recipient_address: "House 9, Sylhet" });
    assert.equal(address.error?.code, "duplicate");
    assert.match(address.error.message, /address/);
  });

  test("a parcel with the same details is linked, also when Steadfast changed the punctuation", async (t) => {
    const same = await recover(t, { recipient_phone: "01712345678", recipient_address: "House 1  Road 2 Dhaka" });
    assert.equal(same.ok, true);
  });
});
