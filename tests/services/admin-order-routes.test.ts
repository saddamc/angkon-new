/**
 * The admin order routes after moving onto withAdminRoute.
 *
 * Proves that the wrapper answers exactly like the old inline checks did:
 * the same 401 / 403 bodies from requireAdminSessionCore, the same
 * `{ error }` body and status for unexpected errors, and the same handling
 * of invalid or non-object JSON bodies. Nothing here contacts a database.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { Order } from "../../src/models/Order.ts";
import { User } from "../../src/models/User.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import { Payment } from "../../src/models/Payment.ts";
import { createAdminToken, requireAdminSessionCore } from "../../src/server/auth/admin-auth.ts";
import * as orderRoute from "../../src/app/api/admin/orders/[id]/route.ts";
import * as detailsRoute from "../../src/app/api/admin/orders/[id]/details/route.ts";
import * as paymentsRoute from "../../src/app/api/admin/orders/[id]/payments/route.ts";
import * as manualPaymentRoute from "../../src/app/api/admin/orders/[id]/payments/manual/route.ts";
import * as codFallbackRoute from "../../src/app/api/admin/orders/[id]/payment/cod-fallback/route.ts";
import * as reopenRoute from "../../src/app/api/admin/orders/[id]/reopen/route.ts";
import * as settlementRoute from "../../src/app/api/admin/orders/[id]/settlement/route.ts";
import * as ordersRoute from "../../src/app/api/admin/orders/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const BASE = "http://localhost:3000/api/admin/orders";
const ADMIN = "admin@angkon.test";

function adminCookie(extra: Record<string, unknown> = {}) {
  const token = createAdminToken({ sub: ADMIN, name: "Admin", role: "admin", ...extra });
  return `nb_admin_token=${token}`;
}

function request(path: string, init: { method?: string; cookie?: string; body?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`${BASE}${path}`, {
    method: init.method || "GET",
    headers: {
      ...(init.cookie ? { cookie: init.cookie } : {}),
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      "user-agent": "node-test",
      ...init.headers,
    },
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
}

const ctx = (id = "AGK-1") => ({ params: Promise.resolve({ id }) });

type Handler = (req: NextRequest, context?: { params: Promise<{ id: string }> }) => Promise<Response>;

/** Every migrated handler, with the method and path it is called with. */
const HANDLERS: Array<[string, string, string, Handler]> = [
  ["GET [id]", "GET", "/AGK-1", orderRoute.GET as Handler],
  ["PATCH [id]", "PATCH", "/AGK-1", orderRoute.PATCH as Handler],
  ["GET details", "GET", "/AGK-1/details", detailsRoute.GET as Handler],
  ["GET payments", "GET", "/AGK-1/payments", paymentsRoute.GET as Handler],
  ["POST payments/manual", "POST", "/AGK-1/payments/manual", manualPaymentRoute.POST as Handler],
  ["POST payment/cod-fallback", "POST", "/AGK-1/payment/cod-fallback", codFallbackRoute.POST as Handler],
  ["POST reopen", "POST", "/AGK-1/reopen", reopenRoute.POST as Handler],
  ["POST settlement", "POST", "/AGK-1/settlement", settlementRoute.POST as Handler],
  ["GET orders", "GET", "", ordersRoute.GET as Handler],
  ["POST orders", "POST", "", ordersRoute.POST as Handler],
];

describe("admin order routes on withAdminRoute", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  /** The account lookup inside requireAdminSessionCore. */
  function stubAccount(t: test.TestContext, account: Record<string, unknown> | null = { role: "admin", isActive: true }) {
    return t.mock.method(User, "findOne", (() => query(account)) as never);
  }

  async function expectSameAsSessionCheck(t: test.TestContext, init: Parameters<typeof request>[1]) {
    for (const [name, method, path, handler] of HANDLERS) {
      const expected = await requireAdminSessionCore(request(path, { ...init, method }));
      assert.equal(expected.authorized, false, `${name}: the scenario must be refused`);
      const res = await handler(request(path, { ...init, method }), ctx());
      assert.equal(res.status, expected.response!.status, `${name}: status`);
      assert.deepEqual(await res.json(), await expected.response!.json(), `${name}: body`);
    }
  }

  test("without a session every route answers 401 exactly like requireAdminSessionCore", async (t) => {
    stubAccount(t);
    await expectSameAsSessionCheck(t, {});
    const res = await settlementRoute.POST(request("/AGK-1/settlement", { method: "POST" }), ctx());
    assert.deepEqual(await res.json(), { error: "Unauthorized. Admin authentication required." });
  });

  test("a tampered token answers 401", async (t) => {
    stubAccount(t);
    await expectSameAsSessionCheck(t, { cookie: adminCookie() + "x" });
  });

  test("another store's tenant id answers 403 exactly like requireAdminSessionCore", async (t) => {
    stubAccount(t);
    await expectSameAsSessionCheck(t, { cookie: adminCookie(), headers: { "x-tenant-id": "other-store" } });
    const res = await detailsRoute.GET(
      request("/AGK-1/details", { cookie: adminCookie(), headers: { "x-tenant-id": "other-store" } }),
      ctx()
    );
    assert.equal(res.status, 403);
  });

  test("a suspended admin account answers 401", async (t) => {
    stubAccount(t, { role: "admin", isActive: false });
    await expectSameAsSessionCheck(t, { cookie: adminCookie() });
  });

  test("a signed-in admin reaches the service, which receives the actor and the body", async (t) => {
    stubAccount(t);
    const order = { _id: "65a1b2c3d4e5f60718293a4b", orderNumber: "AGK-1", total: 1000, paymentMethod: "cod", paymentStatus: "pending", orderStatus: "delivered" };
    t.mock.method(Order, "findOne", (() => Promise.resolve(order)) as never);
    t.mock.method(Order, "findOneAndUpdate", ((_f: unknown, change: any) => query({ ...order, ...change.$set })) as never);
    const audit = t.mock.method(AdminAuditLog, "create", (() => Promise.resolve({})) as never);

    const res = await settlementRoute.POST(
      request("/AGK-1/settlement", {
        method: "POST",
        cookie: adminCookie(),
        body: JSON.stringify({ collectedCodAmount: 1000, settledCodAmount: 940, courierCharge: 60, extra: "kept" }),
        headers: { "x-forwarded-for": "203.0.113.9" },
      }),
      ctx()
    );

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.codSettlementStatus, "settled");
    const entry = audit.mock.calls[0].arguments[0] as Record<string, any>;
    assert.equal(entry.actor, ADMIN);
    assert.equal(entry.tenantId, "angkon-main");
    assert.equal(entry.userAgent, "node-test");
    assert.equal(entry.targetId, "AGK-1");
  });

  test("invalid JSON is read as an empty object, as before", async (t) => {
    stubAccount(t);
    const res = await reopenRoute.POST(
      request("/AGK-1/reopen", { method: "POST", cookie: adminCookie(), body: "{not json" }),
      ctx()
    );
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "ADMIN_REASON_REQUIRED");
  });

  test("a JSON body that is not an object reaches the service unchanged, as before", async (t) => {
    stubAccount(t);
    t.mock.method(console, "error", () => {});
    // Before the wrapper this crashed inside the service (body.reason on null) and the route answered 500.
    const res = await reopenRoute.POST(
      request("/AGK-1/reopen", { method: "POST", cookie: adminCookie(), body: "null" }),
      ctx()
    );
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "Failed to reopen order" });
  });

  test("unexpected errors keep each route's old body and status", async (t) => {
    stubAccount(t);
    t.mock.method(Order, "findOne", (() => {
      throw new Error("database exploded");
    }) as never);
    t.mock.method(Order, "find", (() => {
      throw new Error("database exploded");
    }) as never);
    t.mock.method(Order, "countDocuments", (() => {
      throw new Error("database exploded");
    }) as never);
    t.mock.method(Order, "aggregate", (() => {
      throw new Error("database exploded");
    }) as never);
    const logged = t.mock.method(console, "error", () => {});

    const cases: Array<[Handler, string, string, number, string]> = [
      [orderRoute.GET as Handler, "GET", "/AGK-1", 500, "Failed to load order"],
      [orderRoute.PATCH as Handler, "PATCH", "/AGK-1", 500, "Failed to update order"],
      [detailsRoute.GET as Handler, "GET", "/AGK-1/details", 500, "Failed to load order details."],
      [paymentsRoute.GET as Handler, "GET", "/AGK-1/payments", 503, "Payment history is temporarily unavailable."],
      [manualPaymentRoute.POST as Handler, "POST", "/AGK-1/payments/manual", 500, "Could not record payment entry."],
      [codFallbackRoute.POST as Handler, "POST", "/AGK-1/payment/cod-fallback", 500, "Could not apply COD fallback."],
      [reopenRoute.POST as Handler, "POST", "/AGK-1/reopen", 500, "Failed to reopen order"],
      [settlementRoute.POST as Handler, "POST", "/AGK-1/settlement", 500, "Could not update COD settlement."],
      [ordersRoute.GET as Handler, "GET", "", 503, "Orders are temporarily unavailable. Please retry."],
    ];

    for (const [handler, method, path, status, message] of cases) {
      const body = method === "GET" ? undefined : JSON.stringify({ status: "processing", reason: "Valid reason" });
      const res = await handler(request(path, { method, cookie: adminCookie(), body }), ctx());
      assert.equal(res.status, status, `${method} ${path}: status`);
      assert.deepEqual(await res.json(), { error: message }, `${method} ${path}: body has only the old error text`);
    }

    const list = await ordersRoute.GET(request("", { cookie: adminCookie() }));
    assert.equal(list.headers.get("cache-control"), "no-store, no-cache, must-revalidate");
    assert.ok(logged.mock.callCount() >= cases.length, "each error is still logged");
  });

  test("POST /api/admin/orders still answers 400 for a missing JSON body", async (t) => {
    stubAccount(t);
    // The rate limiter runs first: one creation in this window, well under the limit of 30.
    t.mock.method(RateLimitBucket, "findOneAndUpdate", (() =>
      Promise.resolve({ count: 1, windowStart: new Date(), expiresAt: new Date(Date.now() + 3600_000) })) as never);
    t.mock.method(RateLimitBucket, "findOne", (() => query(null)) as never); // no previous window
    const res = await ordersRoute.POST(request("", { method: "POST", cookie: adminCookie(), body: "{broken" }));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "Invalid JSON body." });
  });
});

describe("stricter body rules (approved): yes/no flags and the payment amount", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function signedIn(t: test.TestContext) {
    t.mock.method(User, "findOne", (() => query({ role: "admin", isActive: true })) as never);
    const orderLookup = t.mock.method(Order, "findOne", (() =>
      query({
        _id: "65a1b2c3d4e5f60718293a4b",
        orderNumber: "AGK-1",
        total: 3000,
        paidAmount: 0,
        paymentMethod: "sslcommerz",
        paymentStatus: "pending",
        orderStatus: "confirmed",
      })) as never);
    const paymentCreate = t.mock.method(Payment, "create", (() => Promise.resolve({ _id: "pay-1" })) as never);
    return { orderLookup, paymentCreate };
  }

  async function post(handler: Handler, path: string, body: unknown, method = "POST") {
    const res = await handler(request(path, { method, cookie: adminCookie(), body: JSON.stringify(body) }), ctx());
    return { status: res.status, data: await res.json() };
  }

  test("customerAgreed must be a real boolean: the string \"false\" no longer counts as agreement", async (t) => {
    const { orderLookup } = signedIn(t);
    for (const customerAgreed of ["false", "true", 1, "yes"]) {
      const { status, data } = await post(codFallbackRoute.POST as Handler, "/AGK-1/payment/cod-fallback", {
        customerAgreed,
        reason: "Card failed twice",
      });
      assert.equal(status, 400, `customerAgreed=${JSON.stringify(customerAgreed)}`);
      assert.equal(data.code, "VALIDATION_ERROR");
      assert.equal(data.error, "customerAgreed must be true or false.");
      assert.ok(data.details.customerAgreed);
    }
    assert.equal(orderLookup.mock.callCount(), 0, "the order is never loaded");
  });

  test("customerAgreed false still gets the service's 422 consent message", async (t) => {
    signedIn(t);
    const { status, data } = await post(codFallbackRoute.POST as Handler, "/AGK-1/payment/cod-fallback", {
      customerAgreed: false,
      reason: "Card failed twice",
    });
    assert.equal(status, 422);
    assert.match(data.error, /Customer consent is required/);
  });

  test("forceCourierOverride and confirmOfflineCollection must be real booleans", async (t) => {
    const { orderLookup } = signedIn(t);
    const cases: Array<[string, unknown]> = [
      ["forceCourierOverride", "false"],
      ["forceCourierOverride", 1],
      ["confirmOfflineCollection", "true"],
      ["confirmOfflineCollection", {}],
    ];
    for (const [name, value] of cases) {
      const { status, data } = await post(orderRoute.PATCH as Handler, "/AGK-1", { paymentStatus: "paid", [name]: value }, "PATCH");
      assert.equal(status, 400, `${name}=${JSON.stringify(value)}`);
      assert.equal(data.code, "VALIDATION_ERROR");
      assert.equal(data.error, `${name} must be true or false.`);
    }
    assert.equal(orderLookup.mock.callCount(), 0);
  });

  test("a manual payment amount must be a number or a string", async (t) => {
    const { paymentCreate } = signedIn(t);
    for (const amount of [true, [500], { value: 500 }, null]) {
      const { status, data } = await post(manualPaymentRoute.POST as Handler, "/AGK-1/payments/manual", { amount });
      assert.equal(status, 400, `amount=${JSON.stringify(amount)}`);
      assert.equal(data.code, "VALIDATION_ERROR");
      assert.equal(data.error, "amount must be a number.");
    }
    assert.equal(paymentCreate.mock.callCount(), 0, "no payment is recorded");
  });

  test("a non-numeric string amount still gets the service's own 400", async (t) => {
    signedIn(t);
    const { status, data } = await post(manualPaymentRoute.POST as Handler, "/AGK-1/payments/manual", { amount: "abc" });
    assert.equal(status, 400);
    assert.deepEqual(data, { error: "Amount must be greater than zero." });
  });
});
