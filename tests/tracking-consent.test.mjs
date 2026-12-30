import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

/* Cookie banner choice: a visitor who declines gets no Meta tracking at all, in
 * the browser, through the relay, or with a Purchase sent by the server.
 * Database, settings and the CAPI sender are stubs, so nothing leaves the test. */

// The relay silences itself when NODE_ENV is development (the default).
process.env.NODE_ENV = "test";

const fix = (globalThis.__metaFix = { sent: [], settings: {}, sessionUserId: null, users: {}, order: null, recorded: new Set() });

const js = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

const STUBS = {
  "@/server/db/mongodb": js(`export async function connectToDatabase() {}`),
  "@/server/meta/capi/meta-capi": js(`
    export async function sendMetaCapiEvent(event, token, pixelId) {
      globalThis.__metaFix.sent.push({ event, token, pixelId });
      return { success: true, status: "accepted" };
    }
    export function extractClientIp() { return "203.0.113.5"; }`),
  "@/server/meta/pixel/pixel-settings": js(`
    export const DEFAULT_TENANT_ID = "angkon-main";
    export async function getPixelSettings() { return globalThis.__metaFix.settings; }`),
  "@/server/security/rate-limit": js(`
    export function clientIp() { return "203.0.113.5"; }
    export function hashIp(ip) { return ip; }
    export async function rateLimitProgressive() { return { allowed: true }; }
    export function createRateLimitResponse() { throw new Error("rate limited"); }`),
  "@/models/MetaEventLog": js(`
    const chain = (value) => ({ lean: async () => value });
    export const MetaEventLog = {
      findOne: (filter) =>
        chain(filter.source === "browser" && globalThis.__metaFix.recorded.has(filter.eventId) ? { _id: "seen" } : null),
      findOneAndUpdate: async (filter) => ({ _id: "log1", ...filter }),
      updateOne: async () => ({}),
    };`),
  "@/server/auth/auth": js(`
    export async function resolveSessionUserId() { return globalThis.__metaFix.sessionUserId; }`),
  "@/models/User": js(`
    export const User = {
      findById: (id) => ({ select: () => ({ lean: async () => globalThis.__metaFix.users[id] ?? null }) }),
    };`),
  "@/models/Product": js(`
    export const Product = { exists: async ({ id }) => (id === 228001 ? { _id: "p1" } : null) };`),
  "@/models/ProductDailyCount": js(`
    export const ProductDailyCount = {
      updateOne: async (filter, update) => { globalThis.__metaFix.counts.push({ filter, update }); },
    };`),
  "@/models/Order": js(`
    export const Order = {
      findOneAndUpdate: async () => globalThis.__metaFix.order,
      findById: () => ({
        select: () => ({ lean: async () => globalThis.__metaFix.order }),
      }),
    };`),
  "@/server/payments/config/sslcommerz": js(`export function isSslcommerzLive() { return true; }`),
};

function resolveAlias(specifier) {
  const target = path.resolve(process.cwd(), "src", specifier.slice(2));
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;
  if (fs.existsSync(`${target}.ts`)) return `${target}.ts`;
  if (fs.existsSync(`${target}.tsx`)) return `${target}.tsx`;
  return `${target}/index.ts`;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    if (specifier.startsWith("@/")) return nextResolve(pathToFileURL(resolveAlias(specifier)).href, context);
    if (
      !context.parentURL?.includes("node_modules") &&
      !context.parentURL?.startsWith("data:") &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[cm]?[jt]sx?$/.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const consent = await import("../src/lib/tracking-consent.ts");
const { sendVerifiedPurchaseCapi } = await import("../src/server/payments/services/payment-capi.ts");
const { POST: relay } = await import("../src/app/api/pixel/events/route.ts");
const { NextRequest } = await import("next/server");

beforeEach(() => {
  fix.sent = [];
  fix.settings = { enabled: true, pixelId: "1234567890", capiAccessToken: "stub-token", testEventCode: "" };
});

test("tracking is on unless the visitor declined", () => {
  assert.equal(consent.hasTrackingConsent("denied"), false);
  for (const value of [undefined, null, "", "granted", "whatever"]) {
    assert.equal(consent.hasTrackingConsent(value), true, `value ${value}`);
  }
});

const beacon = (cookie) =>
  relay(
    new NextRequest("https://www.angkon.net/api/pixel/events", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.angkon.net", "user-agent": "UnitTest/1.0", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ name: "ViewContent", eventId: "view_abc123", url: "/products/x", parameters: { content_ids: ["228001"], value: 3500, currency: "BDT" } }),
    })
  );

test("the relay forwards events, but nothing after a decline", async () => {
  await beacon();
  await beacon("angkon_tracking_consent=granted");
  assert.equal(fix.sent.length, 2);

  const res = await beacon("angkon_tracking_consent=denied");
  assert.equal((await res.json()).reason, "no_consent");
  assert.equal(fix.sent.length, 2);
});

test("a test code sent by the browser is ignored; only the one in Meta settings counts", async () => {
  const hijack = () =>
    relay(
      new NextRequest("https://www.angkon.net/api/pixel/events", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://www.angkon.net" },
        body: JSON.stringify({ name: "ViewContent", eventId: "view_abc123", url: "/products/x", testEventCode: "HIJACK1", parameters: {} }),
      })
    );
  await hijack();
  assert.equal(fix.sent[0].event.testEventCode, undefined);

  fix.settings.testEventCode = "TEST777";
  await hijack();
  assert.equal(fix.sent[1].event.testEventCode, "TEST777");

  const orders = fs.readFileSync("src/server/orders/services/order-create.service.ts", "utf8");
  assert.ok(!orders.includes("body.testEventCode") && !orders.includes("x-meta-test-code"), "orders ignore it too");
});

test("InitiateCheckout counts once per cart, so a checkout reload does not count again", async () => {
  const { checkoutCartSignature, trackInitiateCheckout } = await import("../src/lib/fpixel.ts");
  const names = ["window", "document", "sessionStorage"];
  const saved = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const tracked = [];
  const store = new Map();
  define("window", {
    fbq: (...args) => tracked.push(args),
    location: { pathname: "/checkout", search: "" },
    dispatchEvent: () => true,
  });
  define("document", { cookie: "" });
  define("sessionStorage", { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}");
  try {
    const cart = [
      { productId: 228001, quantity: 1, size: "M", color: "Black" },
      { productId: 228002, quantity: 2, size: "L", color: "" },
    ];
    const open = (items) =>
      trackInitiateCheckout({ num_items: items.length, value: 7400, content_ids: items.map((i) => i.productId), once_key: checkoutCartSignature(items) });

    open(cart);
    open([...cart].reverse()); // reload, same bag in another order
    assert.equal(tracked.length, 1);
    open([{ ...cart[0], quantity: 2 }, cart[1]]); // changed bag
    assert.equal(tracked.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    names.forEach((name, i) => (saved[i] ? Object.defineProperty(globalThis, name, saved[i]) : delete globalThis[name]));
  }
  const checkout = fs.readFileSync("src/app/checkout/_hooks/use-checkout-flow.ts", "utf8");
  assert.ok(checkout.includes("once_key: checkoutCartSignature(items)"));
});

test("a paid online order sends Purchase, but not after a decline", async () => {
  const order = (trackingConsent) => ({
    _id: "o1", orderNumber: "A-1", total: 3500, customer: { fullName: "Test Buyer" },
    items: [{ productId: 228001, quantity: 1, price: 3500 }], visitorContext: { trackingConsent },
  });
  fix.order = order("denied");
  await sendVerifiedPurchaseCapi("o1");
  assert.equal(fix.sent.length, 0);

  fix.order = order("unset");
  await sendVerifiedPurchaseCapi("o1");
  assert.equal(fix.sent.length, 1);
});

test("COD orders, the stored choice and the Pixel loader follow the banner (source checks)", () => {
  const orders = fs.readFileSync("src/server/orders/services/order-create.service.ts", "utf8");
  assert.ok(orders.includes('newOrder.paymentMethod === "cod" && trackingConsent !== "denied"'));
  assert.ok(orders.includes("        trackingConsent,"));
  assert.ok(fs.readFileSync("src/models/Order.ts", "utf8").includes('trackingConsent: { type: String'));
  const pixel = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");
  assert.ok(pixel.includes('const isTracking = isEnabled && consentReady && consent !== "denied"'));
  assert.ok(pixel.includes("if (isTracking) getOrCreateFbc()"));
});

test("declining removes the Meta cookies that were already set", () => {
  const writes = [];
  globalThis.document = { set cookie(v) { writes.push(v); }, get cookie() { return ""; } };
  globalThis.location = { protocol: "https:", hostname: "www.example.com" };
  try {
    consent.writeTrackingConsent("granted");
    assert.equal(writes.length, 1, "accepting removes nothing");

    consent.writeTrackingConsent("denied");
    for (const name of ["_fbp", "_fbc"]) {
      assert.ok(writes.includes(`${name}=; path=/; max-age=0`), `${name} on this host`);
      assert.ok(writes.includes(`${name}=; path=/; max-age=0; domain=.example.com`), `${name} on the whole site`);
    }
  } finally {
    delete globalThis.document;
    delete globalThis.location;
  }
});

test("an order placed after a decline does not store the Meta cookie ids (source check)", () => {
  const orders = fs.readFileSync("src/server/orders/services/order-create.service.ts", "utf8");
  assert.ok(orders.includes('const fbp = trackingConsent === "denied" ? undefined :'));
  assert.ok(orders.includes('const fbc = trackingConsent === "denied" ? undefined :'));
});

test("server events carry the public site address, not the container's", async () => {
  const names = ["NEXT_PUBLIC_SITE_URL", "SITE_URL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_BASE_URL"];
  const saved = names.map((name) => process.env[name]);
  const send = async (siteUrl) => {
    for (const name of names) delete process.env[name];
    if (siteUrl) process.env.NEXT_PUBLIC_SITE_URL = siteUrl;
    // Behind Coolify the app sees its own bind address as the request origin.
    await relay(
      new NextRequest("https://0.0.0.0:3000/api/pixel/events", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://www.angkon.net", "user-agent": "UnitTest/1.0" },
        body: JSON.stringify({ name: "PageView", eventId: "pv_address_1", url: "/sale?a=1" }),
      })
    );
    return fix.sent.at(-1)?.event.eventSourceUrl;
  };
  try {
    assert.equal(await send("https://www.angkon.net/"), "https://www.angkon.net/sale?a=1");
    assert.equal(await send(undefined), "https://www.angkon.net/sale?a=1");
    assert.equal(await send("http://localhost:3000"), "https://www.angkon.net/sale?a=1");
  } finally {
    names.forEach((name, i) => (saved[i] === undefined ? delete process.env[name] : (process.env[name] = saved[i])));
  }
});

test("the cookie box says what it does, and every page's footer can reopen it (source check)", () => {
  const read = (file) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
  const banner = read("src/components/analytics/tracking-consent-banner.tsx");
  assert.match(banner, /Meta কুকি/, "names Meta cookies");
  assert.match(banner, /href="\/privacy-policy"/, "links to the policy");
  assert.match(banner, /choose\("denied"\)[\s\S]*?কুকি বন্ধ করুন[\s\S]*?choose\("granted"\)[\s\S]*?ঠিক আছে/, "each label sits on its own choice");
  assert.match(read("src/components/layout/footer.tsx"), /<TrackingConsentSettingsButton/);
});

/* ── Visitors who turned Meta cookies off are still counted, without identity ── */

const { countForDeclinedVisitor } = await import("../src/lib/anonymous-product-count.ts");
const { POST: countRoute } = await import("../src/app/api/product-counts/route.ts");
const readSource = (file) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

test("the cookie box never opens by itself, and a declined choice is renewed on each visit (source check)", () => {
  const banner = readSource("src/components/analytics/tracking-consent-banner.tsx");
  assert.ok(!banner.includes("readTrackingConsent"), "no first-visit opening");
  assert.match(banner, /if \(detail\?\.open\) setOpen\(true\)/, "opens from Cookie settings");
  assert.match(
    readSource("src/components/analytics/facebook-pixel.tsx"),
    /if \(saved === "denied"\) writeTrackingConsent\("denied"\)/
  );
});

test("only declined visitors send a plain count, without cookies", () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response("{}"); };
  try {
    globalThis.document = { cookie: "angkon_tracking_consent=granted" };
    assert.equal(countForDeclinedVisitor("view", [228001]), false);
    assert.equal(calls.length, 0);

    globalThis.document = { cookie: "angkon_tracking_consent=denied; _fbp=fb.1.2.3" };
    assert.equal(countForDeclinedVisitor("cart", [228001]), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/product-counts");
    assert.equal(calls[0].init.credentials, "omit");
    assert.deepEqual(JSON.parse(calls[0].init.body), { kind: "cart", productId: 228001 });
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.document;
  }
});

test("the count route stores only the product and the day, and sends nothing to Meta", async () => {
  fix.counts = [];
  const post = (body, headers = { origin: "https://shop.test" }) =>
    countRoute(new NextRequest("https://shop.test/api/product-counts", { method: "POST", headers, body: JSON.stringify(body) }));

  assert.equal((await post({ kind: "view", productId: 228001, email: "a@b.c" })).status, 200);
  assert.equal((await post({ kind: "cart", productId: "228001" })).status, 200);
  assert.equal(fix.counts.length, 2);
  assert.deepEqual(Object.keys(fix.counts[0].filter).sort(), ["day", "productId"]);
  assert.deepEqual(fix.counts[0].update, { $inc: { views: 1 } });
  assert.deepEqual(fix.counts[1].update, { $inc: { cartAdds: 1 } });

  assert.equal((await post({ kind: "buy", productId: 228001 })).status, 400);
  assert.equal((await post({ kind: "view", productId: "x" })).status, 400);
  assert.equal((await post({ kind: "view", productId: 999 })).status, 404, "unknown product");
  assert.equal((await post({ kind: "view", productId: 228001 }, {})).status, 403, "no origin");
  assert.equal(fix.counts.length, 2);
  assert.equal(fix.sent.length, 0);
});

test("the product report counts each event once and adds the anonymous totals (source check)", () => {
  const report = readSource("src/app/api/admin/meta/analytics/products/route.ts");
  assert.match(report, /eventName: \{ \$in: \["ViewContent", "AddToCart"\] \},\s*(?:\/\/[^\n]*\s*)*source: "browser"/);
  assert.match(report, /ProductDailyCount\.find\(/);
});
