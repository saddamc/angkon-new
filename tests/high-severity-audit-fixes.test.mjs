import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");

// ── Admin token with a non-Latin display name ───────────────────────────────

const encode = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(value)));
const decode = (value) => new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));

test("admin token: plain btoa cannot encode a Bengali display name", () => {
  assert.throws(() => btoa(JSON.stringify({ name: "আঙ্কন অ্যাডমিন" })));
});

test("admin token: UTF-8 base64 round-trips Bengali and stays identical for ASCII", () => {
  const bengali = { sub: "a@b.com", name: "আঙ্কন অ্যাডমিন", role: "admin" };
  assert.deepEqual(JSON.parse(decode(encode(JSON.stringify(bengali)))), bengali);

  // Tokens issued before the fix were plain btoa() of ASCII JSON and must still verify.
  const ascii = JSON.stringify({ sub: "admin@angkon.net", role: "superadmin" });
  assert.equal(encode(ascii), btoa(ascii));
  assert.equal(decode(btoa(ascii)), ascii);
});

test("admin token: signer and every verifier use the UTF-8 safe codec", () => {
  const login = read("src/app/api/admin/login/route.ts");
  const proxy = read("src/proxy.ts");
  const adminAuth = read("src/server/auth/admin-auth.ts");

  assert.ok(!login.includes("btoa(JSON.stringify("), "login must not btoa() raw JSON");
  assert.ok(login.includes("base64Utf8(JSON.stringify(payload))"));
  assert.ok(!login.includes("JSON.parse(atob(body))"));
  assert.ok(!proxy.includes("JSON.parse(atob(body))"));
  assert.ok(!adminAuth.includes("JSON.parse(atob(body))"));
  assert.ok(proxy.includes("new TextDecoder().decode"));
  assert.ok(adminAuth.includes("new TextDecoder().decode"));
});

// ── Payment retry after a verified failure ──────────────────────────────────

test("payment retry: failed orders re-reserve stock and reopen before a gateway session is offered", () => {
  const initiate = read("src/server/payments/services/initiate-payment.ts");
  const repo = read("src/server/payments/repositories/order-payment.repository.ts");

  assert.ok(repo.includes("reopenForPaymentRetry"));
  assert.ok(repo.includes("reserveStockForOrder(order.items"));
  assert.ok(repo.includes("stockReleasedAt: null"), "released stock must be cleared on reopen");
  assert.ok(repo.includes('orderStatus: "pending"'), "order must leave the failed state");
  assert.ok(repo.includes("restoreReservedItems(reserved.reserved)"), "lost race must give stock back");

  const reopenAt = initiate.indexOf("reopenForPaymentRetry(order)");
  const reuseAt = initiate.indexOf('["initiating", "pending", "unknown"]');
  const createAt = initiate.indexOf("PaymentAttemptRepository.createAttempt");
  assert.ok(reopenAt > 0 && reopenAt < reuseAt && reopenAt < createAt);
  assert.ok(initiate.includes("!order.stockReleasedAt"), "stock guard must not trust a stale stockReservedAt");
});

// ── Guest orders and pre-registered accounts ────────────────────────────────

test("checkout: a guest order is never linked to an unverified account that already has a password", () => {
  const service = read("src/server/orders/services/order-create.service.ts");
  const guard = "!existing.emailVerified && existing.password";
  assert.ok(service.includes(guard));
  assert.ok(service.includes("!raced.emailVerified && raced.password"));
  assert.ok(service.includes('.select("+password")'), "password is select:false and must be requested to be checked");
});
