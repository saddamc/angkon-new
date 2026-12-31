import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

/* Events fired before the Pixel script has loaded (a direct load or refresh of a
 * page) must be held and sent once it is ready, not silently dropped. */

const js = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
globalThis.__capi = { sent: [] };
const STUBS = {
  "@/models/Order": js(`export const Order = { findById: () => ({ select: () => ({ lean: async () => ({}) }) }), findOneAndUpdate: async () => ({
    orderNumber: "A1", total: 1500, customer: { fullName: "Test Buyer" },
    items: [{ productId: 228016, quantity: 1, price: 1500 }] }) };`),
  "@/server/meta/capi/meta-capi": js(`export async function sendMetaCapiEvent(e) { globalThis.__capi.sent.push(e); }`),
  "@/server/payments/config/sslcommerz": js(`export function isSslcommerzLive() { return true; }`),
  "@/server/env/config": js(`export function resolveSiteUrlFromEnv() { return "https://example.test"; }`),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const target = path.resolve(process.cwd(), "src", specifier.slice(2));
      return nextResolve(pathToFileURL(`${target}.ts`).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const win = new EventTarget();
win.location = { pathname: "/checkout", search: "" };
globalThis.window = win;
globalThis.document = { cookie: "" };
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
Object.defineProperty(globalThis, "navigator", { value: { sendBeacon: () => true }, configurable: true });

const pixel = await import("@/lib/fpixel");

const sent = [];
const loadPixel = () => {
  win.fbq = (...args) => sent.push(args);
  win.dispatchEvent(new Event("meta-pixel-ready"));
};

test("an event fired before the pixel loads is sent once when it is ready", () => {
  pixel.trackInitiateCheckout({ num_items: 1, value: 1500, content_ids: [228016] });
  assert.equal(sent.length, 0);

  loadPixel();
  loadPixel();

  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], "InitiateCheckout");
  assert.ok(sent[0][3].eventID);
});

test("held events are dropped when tracking turns out to be off", () => {
  delete win.fbq;
  sent.length = 0;
  pixel.trackViewContent({ content_name: "Shirt", content_ids: [228016] });
  pixel.clearPendingPixelEvents();
  loadPixel();
  assert.equal(sent.length, 0);
});

test("the pixel script announces that it is ready", () => {
  const source = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");
  assert.match(source, /dispatchEvent\(new Event\('meta-pixel-ready'\)\)/);
});

test("the online Purchase sends contents[].item_price", async () => {
  const { sendVerifiedPurchaseCapi } = await import("@/server/payments/services/payment-capi");
  await sendVerifiedPurchaseCapi("order1");
  const [item] = globalThis.__capi.sent[0].customData.contents;
  assert.equal(item.item_price, 1500);
  assert.equal("price" in item, false);
});

test("the first PageView is also sent to the server, once, with the browser's id", () => {
  const beacons = [];
  navigator.sendBeacon = (url) => beacons.push(url);
  const seen = [];
  win.addEventListener("angkon_meta_event", (e) => seen.push(e.detail));

  pixel.sendInitialPageView();
  assert.equal(beacons.length, 0, "nothing to pair with before the script has run");

  win.__angkon_initial_pv_id = "pv_test_1";
  pixel.sendInitialPageView();
  pixel.sendInitialPageView();
  assert.deepEqual(beacons, ["/api/pixel/events"]);
  assert.equal(seen[0].name, "PageView");
  assert.equal(seen[0].parameters.eventId, "pv_test_1");
});

test("the component sends the first PageView on the ready signal, not on script load", () => {
  // next/script never calls onLoad for an inline script.
  const source = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");
  assert.match(source, /addEventListener\(PIXEL_READY_EVENT, send\)/);
  assert.doesNotMatch(source, /onLoad=/);
});

test("Later page views are sent once, with our own event id", () => {
  const source = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");
  const init = source.indexOf("fbq('init'");
  // Meta's script sends its own PageView on page moves unless this is set...
  const noAuto = source.indexOf("fbq.disablePushState = true");
  // ...and drops ours as a repeat unless this is set. One without the other loses page views.
  const allowOurs = source.indexOf("fbq.allowDuplicatePageViews = true");
  assert.ok(noAuto > 0 && noAuto < init, "disablePushState must be set before init");
  assert.ok(allowOurs > 0 && allowOurs < init, "allowDuplicatePageViews must be set before init");
});
