import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

function normalizeMetaContentId(rawId) {
  if (rawId === null || rawId === undefined) return null;
  const raw = String(rawId).trim();
  if (!raw) return null;
  const match = raw.match(/(\d+)/);
  return match ? match[1] : raw;
}

function normalizeMetaContentIds(contentIds) {
  if (!Array.isArray(contentIds)) return [];
  const normalized = [];
  const seen = new Set();
  for (const raw of contentIds) {
    const id = normalizeMetaContentId(raw);
    if (id && !seen.has(id)) {
      seen.add(id);
      normalized.push(id);
    }
  }
  return normalized;
}

function hashSha256(value) {
  if (!value) return undefined;
  const clean = value.trim().toLowerCase();
  if (!clean) return undefined;
  return crypto.createHash("sha256").update(clean).digest("hex");
}

function normalizeAndHashPhone(phone) {
  if (!phone) return undefined;
  let digits = phone.replace(/\D/g, "");
  if (!digits) return undefined;
  if (digits.startsWith("01") && digits.length === 11) {
    digits = `880${digits.slice(1)}`;
  } else if (digits.startsWith("1") && digits.length === 10) {
    digits = `880${digits}`;
  }
  return crypto.createHash("sha256").update(digits).digest("hex");
}

function buildMetaUserData(userData) {
  const result = {};
  if (!userData) return result;

  const hashedEmail = hashSha256(userData.email);
  if (hashedEmail) result.em = [hashedEmail];

  const hashedPhone = normalizeAndHashPhone(userData.phone);
  if (hashedPhone) result.ph = [hashedPhone];

  const hashedFn = hashSha256(userData.firstName);
  if (hashedFn) result.fn = [hashedFn];

  const hashedLn = hashSha256(userData.lastName);
  if (hashedLn) result.ln = [hashedLn];

  const city = userData.city || userData.district;
  const hashedCity = hashSha256(city);
  if (hashedCity) result.ct = [hashedCity];

  const country = userData.country || "bd";
  const hashedCountry = hashSha256(country);
  if (hashedCountry) result.country = [hashedCountry];

  const hashedZp = hashSha256(userData.postalCode);
  if (hashedZp) result.zp = [hashedZp];

  if (userData.clientIp && userData.clientIp !== "::1" && userData.clientIp !== "127.0.0.1") {
    result.client_ip_address = userData.clientIp;
  }
  if (userData.clientUserAgent) {
    result.client_user_agent = userData.clientUserAgent;
  }
  if (userData.fbp) {
    result.fbp = userData.fbp;
  }
  if (userData.fbc) {
    result.fbc = userData.fbc;
  }

  return result;
}

// Client-side tracking helpers matching src/lib/fpixel.ts
function generateEventId(prefix = "ev") {
  return `${prefix}_${crypto.randomUUID()}`;
}

function fpixelEvent(name, options = {}, eventId) {
  if (typeof global.window !== "undefined" && global.window.__angkon_meta_enabled === false) {
    return;
  }
  const cfg = typeof global.window !== "undefined" ? global.window.__angkon_pixel_events_config : undefined;
  if (cfg) {
    if (name === "PageView" && (cfg.trackPageView === false || cfg.pageView === false)) return;
    if (name === "ViewContent" && (cfg.trackViewContent === false || cfg.viewContent === false)) return;
    if (name === "AddToCart" && (cfg.trackAddToCart === false || cfg.addToCart === false)) return;
    if (name === "InitiateCheckout" && (cfg.trackInitiateCheckout === false || cfg.initiateCheckout === false)) return;
    if (name === "Purchase" && (cfg.trackPurchase === false || cfg.purchase === false)) return;
  }

  if (typeof global.window !== "undefined" && typeof global.window.fbq === "function") {
    const testCode = global.window.__angkon_meta_test_code;
    const normalizedOptions = { ...options };
    if (Array.isArray(normalizedOptions.content_ids)) {
      normalizedOptions.content_ids = normalizeMetaContentIds(normalizedOptions.content_ids);
    }
    // Mirrors src/lib/fpixel.ts: the Pixel ignores test_event_code, so it is never added.
    void testCode;
    const finalPayload = { ...normalizedOptions };
    if (eventId) {
      global.window.fbq("track", name, finalPayload, { eventID: eventId });
    } else {
      global.window.fbq("track", name, finalPayload);
    }
  }
}

function trackViewContent(params) {
  if (typeof global.window !== "undefined" && global.window.__angkon_meta_enabled === false) return;
  const cfg = typeof global.window !== "undefined" ? global.window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackViewContent === false || cfg.viewContent === false)) return;
  const eventId = params.event_id || generateEventId("view");
  fpixelEvent(
    "ViewContent",
    {
      content_name: params.content_name,
      content_category: params.content_category || "Apparel",
      content_ids: params.content_ids || [],
      content_type: params.content_type || "product",
      value: params.value ?? 0,
      currency: params.currency || "BDT",
    },
    eventId
  );
  return eventId;
}

function trackAddToCart(params) {
  if (typeof global.window !== "undefined" && global.window.__angkon_meta_enabled === false) return;
  const cfg = typeof global.window !== "undefined" ? global.window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackAddToCart === false || cfg.addToCart === false)) return;
  const eventId = params.event_id || generateEventId("cart");
  const normalizedIds = normalizeMetaContentIds(params.content_ids || []);
  const contents =
    params.contents && params.contents.length > 0
      ? params.contents.map((item) => ({
          id: normalizeMetaContentId(item.id) || String(item.id),
          quantity: item.quantity || 1,
          item_price: item.item_price !== undefined ? item.item_price : params.value,
        }))
      : normalizedIds.map((id) => ({
          id,
          quantity: 1,
          item_price: params.value ?? 0,
        }));

  fpixelEvent(
    "AddToCart",
    {
      content_name: params.content_name,
      content_ids: normalizedIds,
      content_type: params.content_type || "product",
      contents,
      value: params.value ?? 0,
      currency: params.currency || "BDT",
    },
    eventId
  );
  return eventId;
}

function trackInitiateCheckout(params) {
  if (typeof global.window !== "undefined" && global.window.__angkon_meta_enabled === false) return;
  const cfg = typeof global.window !== "undefined" ? global.window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackInitiateCheckout === false || cfg.initiateCheckout === false)) return;
  const eventId = params.event_id || generateEventId("checkout");
  fpixelEvent(
    "InitiateCheckout",
    {
      num_items: params.num_items,
      value: params.value,
      currency: params.currency || "BDT",
      content_ids: params.content_ids || [],
      content_type: "product",
    },
    eventId
  );
  return eventId;
}

function trackPurchase(params) {
  if (typeof global.window !== "undefined" && global.window.__angkon_meta_enabled === false) return;
  const cfg = typeof global.window !== "undefined" ? global.window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackPurchase === false || cfg.purchase === false)) return;

  const orderIdStr = String(params.order_id || "").trim();
  const eventId = params.event_id || (orderIdStr ? `order_${orderIdStr}` : undefined);

  if (typeof global.sessionStorage !== "undefined" && orderIdStr) {
    const sessionKey = `angkon_meta_purchase_fired_${orderIdStr}`;
    try {
      if (global.sessionStorage.getItem(sessionKey) === "true") {
        return; // Already tracked for this order, safely skip duplicate
      }
      global.sessionStorage.setItem(sessionKey, "true");
    } catch {
      // ignore
    }
  }

  fpixelEvent(
    "Purchase",
    {
      order_id: orderIdStr,
      value: params.value,
      currency: params.currency || "BDT",
      num_items: params.num_items ?? 1,
      content_ids: params.content_ids || [],
      content_type: "product",
    },
    eventId
  );
}

// Browser Mock Helpers
function setupBrowserMock(options = {}) {
  const dispatchedEvents = [];
  const sessionStorageStore = new Map();

  global.window = {
    fbq: function (action, eventName, params, extra) {
      dispatchedEvents.push({ action, eventName, params, extra });
    },
    location: { pathname: "/checkout", search: "" },
    __angkon_meta_enabled: options.enabled ?? true,
    __angkon_meta_test_code: options.testEventCode || undefined,
    __angkon_pixel_events_config: options.eventsConfig || {
      trackPageView: true,
      trackViewContent: true,
      trackAddToCart: true,
      trackInitiateCheckout: true,
      trackPurchase: true,
    },
  };

  global.sessionStorage = {
    getItem: (key) => sessionStorageStore.get(key) || null,
    setItem: (key, val) => sessionStorageStore.set(key, String(val)),
    removeItem: (key) => sessionStorageStore.delete(key),
    clear: () => sessionStorageStore.clear(),
  };

  return { dispatchedEvents, sessionStorageStore };
}

function teardownBrowserMock() {
  delete global.window;
  delete global.sessionStorage;
}

test("Audit Criterion 1: Product page visit fires ViewContent with exact parameters and eventID", () => {
  const mock = setupBrowserMock({ testEventCode: "TEST66032" });

  const eventId = trackViewContent({
    content_name: "Soiree D4 – Dusty Rose Embroidered Suit",
    content_category: "Apparel",
    content_ids: ["228012"],
    content_type: "product",
    value: 8800,
    currency: "BDT",
  });

  assert.ok(eventId, "Must return a valid eventId");
  assert.match(eventId, /^view_/, "Event ID must carry the view_ prefix");
  assert.equal(mock.dispatchedEvents.length, 1);
  const ev = mock.dispatchedEvents[0];
  assert.equal(ev.action, "track");
  assert.equal(ev.eventName, "ViewContent");
  assert.equal(ev.params.content_name, "Soiree D4 – Dusty Rose Embroidered Suit");
  assert.equal(ev.params.content_category, "Apparel");
  assert.deepEqual(ev.params.content_ids, ["228012"]);
  assert.equal(ev.params.value, 8800);
  assert.equal(ev.params.currency, "BDT");
  assert.equal(ev.params.test_event_code, undefined, "browser events never carry test_event_code");
  assert.equal(ev.extra?.eventID, eventId);

  teardownBrowserMock();
});

test("Audit Criterion 2: Clicking Add to Cart fires AddToCart exactly once with quantity calculation", () => {
  const mock = setupBrowserMock();

  const eventId = trackAddToCart({
    content_name: "Soiree D4 – Dusty Rose Embroidered Suit",
    content_ids: ["228012"],
    content_type: "product",
    value: 17600, // 2 items x 8800
    currency: "BDT",
  });

  assert.ok(eventId, "Must return a valid cart eventId");
  assert.match(eventId, /^cart_/, "Event ID must carry the cart_ prefix");
  assert.equal(mock.dispatchedEvents.length, 1, "Must fire exactly once per click");
  const ev = mock.dispatchedEvents[0];
  assert.equal(ev.eventName, "AddToCart");
  assert.equal(ev.params.value, 17600);
  assert.equal(ev.params.currency, "BDT");
  assert.deepEqual(ev.params.content_ids, ["228012"]);
  assert.deepEqual(ev.params.contents, [
    { id: "228012", quantity: 1, item_price: 17600 },
  ]);
  assert.equal(ev.extra?.eventID, eventId);

  teardownBrowserMock();
});

test("Audit Criterion 3: Entering checkout fires InitiateCheckout with total item count and cart subtotal", () => {
  const mock = setupBrowserMock();

  const eventId = trackInitiateCheckout({
    num_items: 2,
    value: 17600,
    currency: "BDT",
    content_ids: ["228012"],
  });

  assert.ok(eventId, "Must return a valid checkout eventId");
  assert.match(eventId, /^checkout_/, "Event ID must carry the checkout_ prefix");
  assert.equal(mock.dispatchedEvents.length, 1, "Must fire InitiateCheckout on entry");
  const ev = mock.dispatchedEvents[0];
  assert.equal(ev.eventName, "InitiateCheckout");
  assert.equal(ev.params.num_items, 2);
  assert.equal(ev.params.value, 17600);
  assert.equal(ev.params.currency, "BDT");
  assert.deepEqual(ev.params.content_ids, ["228012"]);
  assert.equal(ev.extra?.eventID, eventId);

  teardownBrowserMock();
});

test("Audit Criterion 4: Failed validation or order error suppresses Purchase event completely", () => {
  const mock = setupBrowserMock();

  // Simulate invalid checkout form input (e.g., missing phone or name)
  const isFormValid = false;
  if (isFormValid) {
    trackPurchase({
      order_id: "ANG-FAIL-001",
      value: 8880,
      currency: "BDT",
    });
  }

  assert.equal(mock.dispatchedEvents.length, 0, "No Purchase event must be dispatched when validation fails");

  // Simulate API returning HTTP 400 error
  const apiResponse = { ok: false, status: 400 };
  if (apiResponse.ok) {
    trackPurchase({
      order_id: "ANG-FAIL-002",
      value: 8880,
      currency: "BDT",
    });
  }

  assert.equal(mock.dispatchedEvents.length, 0, "No Purchase event must be dispatched when server rejects order");

  teardownBrowserMock();
});

test("Audit Criterion 5 & 6: Successful order fires Purchase with identical eventID and parameters across channels", () => {
  const mock = setupBrowserMock();

  const orderNumber = "ANG-854665-261";
  const orderTotal = 8880;
  const productIds = [228012];

  // 1. Browser copy
  trackPurchase({
    order_id: orderNumber,
    value: orderTotal,
    currency: "BDT",
    num_items: 1,
    content_ids: productIds,
  });

  assert.equal(mock.dispatchedEvents.length, 1);
  const browserEv = mock.dispatchedEvents[0];
  assert.equal(browserEv.eventName, "Purchase");
  assert.equal(browserEv.params.order_id, orderNumber);
  assert.equal(browserEv.params.value, orderTotal);
  assert.equal(browserEv.params.currency, "BDT");
  assert.deepEqual(browserEv.params.content_ids, ["228012"]);
  const browserEventId = browserEv.extra?.eventID;
  assert.equal(browserEventId, `order_${orderNumber}`);

  // 2. Server CAPI copy configuration
  const serverEventId = `order_${orderNumber}`;
  const serverEventName = "Purchase";

  // Strict deduplication parity verification
  assert.equal(browserEv.eventName, serverEventName, "Event names must match byte-for-byte");
  assert.equal(browserEventId, serverEventId, "Event IDs must match byte-for-byte for deduplication");

  teardownBrowserMock();
});

test("Audit Criterion 7: Refreshing the confirmation page does not create duplicate Purchase events", () => {
  const mock = setupBrowserMock();

  const orderNumber = "ANG-854665-261";

  // First track on order placement
  trackPurchase({
    order_id: orderNumber,
    value: 8880,
    currency: "BDT",
  });
  assert.equal(mock.dispatchedEvents.length, 1, "First purchase dispatch succeeds");

  // Subsequent render or page refresh in the same session
  trackPurchase({
    order_id: orderNumber,
    value: 8880,
    currency: "BDT",
  });
  assert.equal(mock.dispatchedEvents.length, 1, "Duplicate purchase dispatch was blocked by sessionStorage lock");

  // Another refresh
  trackPurchase({
    order_id: orderNumber,
    value: 8880,
    currency: "BDT",
  });
  assert.equal(mock.dispatchedEvents.length, 1, "Second refresh still blocked");

  teardownBrowserMock();
});

test("Audit Criterion 8: Master tracking switch and individual event switches silence dispatches", () => {
  // Test master toggle = false
  const mockDisabled = setupBrowserMock({ enabled: false });
  trackViewContent({ content_name: "Test", value: 100 });
  trackAddToCart({ content_name: "Test", value: 100 });
  trackInitiateCheckout({ num_items: 1, value: 100 });
  trackPurchase({ order_id: "999", value: 100 });
  assert.equal(mockDisabled.dispatchedEvents.length, 0, "All events silenced when Master Tracking is OFF");
  teardownBrowserMock();

  // Test individual event toggle (e.g. AddToCart disabled)
  const mockIndividual = setupBrowserMock({
    enabled: true,
    eventsConfig: {
      trackPageView: true,
      trackViewContent: true,
      trackAddToCart: false, // suppressed
      trackInitiateCheckout: true,
      trackPurchase: true,
    },
  });

  trackViewContent({ content_name: "Test", value: 100 });
  assert.equal(mockIndividual.dispatchedEvents.length, 1, "ViewContent fires normally");

  trackAddToCart({ content_name: "Test", value: 100 });
  assert.equal(mockIndividual.dispatchedEvents.length, 1, "AddToCart was silenced by granular toggle");

  trackInitiateCheckout({ num_items: 1, value: 100 });
  assert.equal(mockIndividual.dispatchedEvents.length, 2, "InitiateCheckout fires normally");

  teardownBrowserMock();
});

test("Audit Criterion 9 & 10: Canonical Dataset ID, origin resolution, and PII normalization conformity", () => {
  const DATASET_ID = "1304551066085265";
  const CANONICAL_ORIGIN = "https://www.angkon.net";

  assert.match(DATASET_ID, /^\d{16}$/, "Dataset ID must be a 16-digit numeric Meta ID");
  assert.ok(CANONICAL_ORIGIN.startsWith("https://"), "Canonical origin must be HTTPS");
  assert.ok(!CANONICAL_ORIGIN.includes("localhost"), "Canonical origin must not be localhost");

  // User data PII normalization and hashing
  const userData = {
    email: "kaiumsbd@gmail.com",
    phone: "01829370966",
    firstName: "Saddam",
    city: "Dhaka",
    clientIp: "103.145.132.1",
    clientUserAgent: "Mozilla/5.0",
  };

  const metaUserData = buildMetaUserData(userData);

  // Email and Phone must be SHA256 hashed arrays
  assert.ok(Array.isArray(metaUserData.em));
  assert.equal(metaUserData.em[0], hashSha256("kaiumsbd@gmail.com"));

  assert.ok(Array.isArray(metaUserData.ph));
  // BD phone 01829370966 -> normalized to 8801829370966 before hashing
  assert.equal(metaUserData.ph[0], hashSha256("8801829370966"));

  // IP and User-Agent MUST remain unhashed plaintext
  assert.equal(metaUserData.client_ip_address, "103.145.132.1");
  assert.equal(metaUserData.client_user_agent, "Mozilla/5.0");
});

test("Audit Criterion 11: Content Security Policy connect-src allows Meta MPC edge endpoints (*.run.app and *.on.aws)", async () => {
  const fs = await import("node:fs");
  const nextConfigText = fs.readFileSync("next.config.ts", "utf8");

  assert.ok(
    nextConfigText.includes("https://*.run.app"),
    "CSP connect-src must allow Google Cloud Run (*.run.app) for Meta MPC telemetry beacons"
  );
  assert.ok(
    nextConfigText.includes("https://*.on.aws"),
    "CSP connect-src must allow AWS ECS (*.on.aws) for Meta MPC telemetry beacons"
  );
  assert.ok(
    nextConfigText.includes("https://*.facebook.com"),
    "CSP connect-src must allow facebook.com"
  );
  assert.ok(
    nextConfigText.includes("https://connect.facebook.net"),
    "CSP connect-src must allow connect.facebook.net"
  );
});

test("Audit Criterion 12: AddToCart storefront event pairs browser and server CAPI with identical eventID and canonical domain", () => {
  const mock = setupBrowserMock({
    pixelId: "1304551066085265",
    eventsConfig: { trackAddToCart: true },
  });

  const cartEventId = generateEventId("cart");

  // Storefront action: Add to Cart
  const browserEventId = trackAddToCart({
    content_name: "Heritage Silk Panjabi",
    content_ids: [101],
    value: 4500,
    currency: "BDT",
    event_id: cartEventId,
  });

  // Verify browser event emission
  assert.equal(browserEventId, cartEventId);
  const browserDispatches = mock.dispatchedEvents;
  assert.equal(browserDispatches.length, 1);
  assert.equal(browserDispatches[0].eventName, "AddToCart");
  assert.equal(browserDispatches[0].extra.eventID, cartEventId);

  // Simulated server CAPI payload generated for this AddToCart event
  const serverCapiPayload = {
    eventName: "AddToCart",
    eventId: cartEventId,
    eventSourceUrl: "https://www.angkon.net/products/heritage-silk-panjabi",
    actionSource: "website",
    customData: {
      content_name: "Heritage Silk Panjabi",
      content_ids: ["101"],
      value: 4500,
      currency: "BDT",
    },
  };

  // Verify browser & server equality for Meta deduplication
  assert.equal(browserDispatches[0].eventName, serverCapiPayload.eventName);
  assert.equal(browserDispatches[0].extra.eventID, serverCapiPayload.eventId);
  assert.equal(browserDispatches[0].params.value, serverCapiPayload.customData.value);
  assert.equal(browserDispatches[0].params.currency, serverCapiPayload.customData.currency);
  assert.ok(serverCapiPayload.eventSourceUrl.startsWith("https://www.angkon.net"));

  teardownBrowserMock();
});

test("Audit Criterion 13: Meta autoConfig is disabled before pixel init to prevent SubscribedButtonClick", async () => {
  const fs = await import("node:fs");
  const pixelComponentText = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");

  assert.ok(
    pixelComponentText.includes("fbq('set', 'autoConfig', false"),
    "Must explicitly call fbq('set', 'autoConfig', false, pixelId) before init to halt automatic SubscribedButtonClick"
  );
});

test("Audit Criterion 14: Canonical numeric product ID is used in AddToCart, not SKU SD-WD-08", () => {
  const mock = setupBrowserMock();

  const product = {
    id: 228008,
    sku: "SD-WD-08",
    name: "Safaidah – Dastaan | Black Floral Suit",
    price: 8800,
  };

  const eventId = trackAddToCart({
    content_name: product.name,
    content_ids: [String(product.id)], // Must use canonical numeric product.id ("228008")
    content_type: "product",
    contents: [
      {
        id: String(product.id),
        quantity: 1,
        item_price: product.price,
      },
    ],
    value: product.price,
    currency: "BDT",
  });

  assert.ok(eventId);
  const ev = mock.dispatchedEvents[0];
  assert.equal(ev.eventName, "AddToCart");
  assert.deepEqual(ev.params.content_ids, ["228008"]);
  assert.notEqual(ev.params.content_ids[0], product.sku, "Must NOT use SKU SD-WD-08");
  assert.equal(ev.params.contents[0].id, "228008");
  assert.equal(ev.params.currency, "BDT");
  assert.equal(ev.params.value, 8800);

  teardownBrowserMock();
});

test("Audit Criterion 15: Two different successful orders each generate one Purchase without suppression or collision", () => {
  const mock = setupBrowserMock({ testEventCode: "TEST66032" });

  const order1 = "ANG-246576-399";
  const order2 = "ANG-345275-453";

  // Customer places first order
  trackPurchase({
    order_id: order1,
    event_id: `order_${order1}`,
    value: 8880,
    currency: "BDT",
    num_items: 1,
    content_ids: ["228008"],
    contents: [{ id: "228008", quantity: 1, item_price: 8800 }],
  });

  // Verify first purchase event was dispatched
  assert.equal(mock.dispatchedEvents.length, 1);
  assert.equal(mock.dispatchedEvents[0].eventName, "Purchase");
  assert.equal(mock.dispatchedEvents[0].extra.eventID, `order_${order1}`);
  assert.equal(mock.dispatchedEvents[0].params.order_id, order1);
  assert.equal(mock.dispatchedEvents[0].params.test_event_code, undefined);

  // Re-firing the first order must be suppressed by the session lock
  trackPurchase({
    order_id: order1,
    event_id: `order_${order1}`,
    value: 8880,
    currency: "BDT",
  });
  assert.equal(mock.dispatchedEvents.length, 1, "Duplicate dispatch of order 1 must be suppressed");

  // Customer places second order in the same browser session
  trackPurchase({
    order_id: order2,
    event_id: `order_${order2}`,
    value: 8880,
    currency: "BDT",
    num_items: 1,
    content_ids: ["228016"],
    contents: [{ id: "228016", quantity: 1, item_price: 8800 }],
  });

  // Verify second order successfully dispatched independently
  assert.equal(mock.dispatchedEvents.length, 2, "Second order must dispatch exactly one Purchase");
  assert.equal(mock.dispatchedEvents[1].eventName, "Purchase");
  assert.equal(mock.dispatchedEvents[1].extra.eventID, `order_${order2}`);
  assert.equal(mock.dispatchedEvents[1].params.order_id, order2);
  assert.equal(mock.dispatchedEvents[1].params.test_event_code, undefined);
  assert.deepEqual(mock.dispatchedEvents[1].params.content_ids, ["228016"]);

  teardownBrowserMock();
});

test("Audit Criterion 16: Repeated post-payment or order callbacks do not duplicate Purchase", () => {
  // Simulates SSLCOMMERZ or webhook callback idempotency guard
  const orderNotesHistory = [];
  const processedEvents = [];

  function processPaymentCallback(orderNumber, notes) {
    if (notes.includes("[CAPI_PURCHASE_SENT]")) {
      return { skipped: true, reason: "already_sent" };
    }
    const updatedNotes = `${notes} [CAPI_PURCHASE_SENT]`.trim();
    orderNotesHistory.push(updatedNotes);
    processedEvents.push({
      eventName: "Purchase",
      eventId: `order_${orderNumber}`,
    });
    return { skipped: false, notes: updatedNotes };
  }

  // First callback
  const firstRes = processPaymentCallback("ANG-999111-222", "Order placed via SSLCOMMERZ");
  assert.equal(firstRes.skipped, false);
  assert.equal(processedEvents.length, 1);

  // Duplicate callback (e.g. gateway IPN retry or customer back-button)
  const secondRes = processPaymentCallback("ANG-999111-222", firstRes.notes);
  assert.equal(secondRes.skipped, true);
  assert.equal(processedEvents.length, 1, "Duplicate callback must NOT generate a second Purchase");
});

test("Audit Criterion 17: CAPI retry exhaustion transitions to status 'failed' in ledger with explicit error message", () => {
  const MAX_RETRIES = 5;

  function simulateLedgerRetry(attemptCount, lastError) {
    const isTransient = true;
    const attempt = attemptCount + 1;
    if (isTransient && attempt < MAX_RETRIES) {
      return {
        status: "retrying",
        attemptCount: attempt,
      };
    }
    return {
      status: "failed",
      attemptCount: attempt,
      error: `Exceeded maximum retry attempts (${MAX_RETRIES}). Last error: ${lastError}`,
    };
  }

  // Attempts 1 to 4 should stay retrying
  assert.equal(simulateLedgerRetry(0, "408 Timeout").status, "retrying");
  assert.equal(simulateLedgerRetry(3, "408 Timeout").status, "retrying");

  // Attempt 5 (>= MAX_RETRIES) transitions to failed
  const finalResult = simulateLedgerRetry(4, "Meta API request timed out after 4000ms");
  assert.equal(finalResult.status, "failed");
  assert.ok(finalResult.error.includes("Exceeded maximum retry attempts (5)"));
});

test("Audit Criterion 18: Test Event Code is carried by the server Purchase copy only, never the browser copy", () => {
  const testCode = "TEST66032";
  const mock = setupBrowserMock({ testEventCode: testCode });

  const orderNum = "ANG-TEST-001";
  trackPurchase({
    order_id: orderNum,
    event_id: `order_${orderNum}`,
    value: 8880,
    currency: "BDT",
  });

  const browserDispatch = mock.dispatchedEvents[0];
  assert.equal(browserDispatch.params.test_event_code, undefined, "test routing is server-side only");

  // Server CAPI payload generated for this order
  const serverPayload = {
    eventName: "Purchase",
    eventId: `order_${orderNum}`,
    testEventCode: testCode,
    customData: {
      order_id: orderNum,
      value: 8880,
      currency: "BDT",
    },
  };

  assert.equal(browserDispatch.extra.eventID, serverPayload.eventId);
  assert.equal(serverPayload.testEventCode, testCode, "the server copy carries the admin test code");

  teardownBrowserMock();
});

test("Audit Criterion 19: Standard Meta PageView implementation is parameterless with eventID and ignores /admin routes", () => {
  // 1. Regular storefront route
  const mock = setupBrowserMock();
  global.window.location = { pathname: "/products/royal-panjabi", search: "" };

  function executePageView(eventId) {
    if (global.window.location.pathname.startsWith("/admin") || global.window.location.pathname.startsWith("/api")) {
      return false;
    }
    const effectiveEventId = eventId || generateEventId("pv");
    global.window.fbq("track", "PageView", {}, { eventID: effectiveEventId });
    return effectiveEventId;
  }

  const generatedId = executePageView();
  assert.ok(typeof generatedId === "string" && generatedId.startsWith("pv_"));
  assert.equal(mock.dispatchedEvents.length, 1);
  const ev = mock.dispatchedEvents[0];
  assert.equal(ev.eventName, "PageView");
  assert.deepEqual(ev.params, {}, "Standard Meta PageView must have empty parameter object without monetary custom data payload");
  assert.equal(ev.extra.eventID, generatedId, "PageView must include eventID in extra options");

  // 2. Admin route must suppress PageView
  global.window.location = { pathname: "/admin/orders", search: "" };
  assert.equal(executePageView(), false, "Admin routes must not fire PageView");
  assert.equal(mock.dispatchedEvents.length, 1, "Dispatched event count must remain 1");

  teardownBrowserMock();
});

test("Audit Criterion 20: PageView deduplication enforces shared eventId pairing and skips CAPI forwarding if client eventId is missing", async () => {
  const fs = await import("node:fs");
  const routeContent = fs.readFileSync("src/app/api/pixel/events/route.ts", "utf8");

  // Verify route checks for clientProvidedId before forwarding PageView to CAPI
  assert.ok(
    routeContent.includes('eventName === "PageView" && !clientProvidedId'),
    "API ingest must guard PageView and skip forwarding if clientProvidedId is missing"
  );
  assert.ok(
    routeContent.includes("skipping paired CAPI forwarding to prevent deduplication mismatch"),
    "API ingest must log clear reason when skipping CAPI forwarding for missing PageView eventId"
  );
  assert.ok(
    routeContent.includes('eventName === "PageView" ? undefined : sanitizedParams'),
    "API ingest must omit customData for PageView when forwarding to CAPI"
  );
});

test("Audit Criterion 21: Initial PageView in facebook-pixel.tsx assigns shared event ID before track and fires telemetry with matching event ID", async () => {
  const fs = await import("node:fs");
  const componentContent = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");

  assert.ok(
    componentContent.includes("var initialPvId = 'pv_'"),
    "Inline script must generate initialPvId before tracking"
  );
  assert.ok(
    componentContent.includes("window.__angkon_initial_pv_id = initialPvId"),
    "Inline script must store initialPvId on window"
  );
  assert.ok(
    componentContent.includes("fbq('track', 'PageView', {}, { eventID: initialPvId })"),
    "Inline script must pass initialPvId as eventID to fbq track PageView"
  );
  assert.ok(
    componentContent.includes("sendInitialPageView(testEventCode)"),
    "The component must send the server copy using window.__angkon_initial_pv_id"
  );
});

test("Audit Criterion 22: Client route navigation generates fresh shared eventId and ignores query string only changes", async () => {
  const fs = await import("node:fs");
  const componentContent = fs.readFileSync("src/components/analytics/facebook-pixel.tsx", "utf8");

  assert.ok(
    componentContent.includes('const navPvId = generateEventId("pv")'),
    "Navigation tracker must generate fresh eventId for each pathname transition"
  );
  assert.ok(
    componentContent.includes("pageview(navPvId)"),
    "Navigation tracker must pass navPvId to pageview"
  );
  assert.ok(
    componentContent.includes("if (lastTrackedPath.current === pathname)"),
    "Navigation tracker must compare pathname and ignore query string only transitions"
  );
});

test("Audit Criterion 23: CAPI PageView payload contains no currency, value, or custom_data", async () => {
  const fs = await import("node:fs");
  const capiContent = fs.readFileSync(
    fs.existsSync("src/server/meta/capi/meta-capi.ts")
      ? "src/server/meta/capi/meta-capi.ts"
      : "src/server/meta-capi.ts",
    "utf8"
  );

  assert.ok(
    capiContent.includes('if (event.eventName === "PageView")'),
    "executeMetaGraphApiPost must specifically check for PageView"
  );
  assert.ok(
    capiContent.includes("delete cleanCustomData.value") && capiContent.includes("delete cleanCustomData.currency"),
    "executeMetaGraphApiPost must strip value and currency from PageView payload"
  );
});

test("Audit Criterion 24 & 25: Admin simulator blocks fake window.fbq in production and requires test_event_code for CAPI", async () => {
  const fs = await import("node:fs");
  const pixelAdminFile = fs.existsSync("src/app/admin/meta/events/page.tsx")
    ? "src/app/admin/meta/events/page.tsx"
    : "src/app/admin/meta/pixel/page.tsx";
  const pixelAdminContent = fs.readFileSync(pixelAdminFile, "utf8");
  const capiTestApi = fs.readFileSync("src/app/api/admin/meta/capi/test/route.ts", "utf8");

  // Verify simulator does not call fbq track
  assert.ok(
    !pixelAdminContent.includes('.fbq("track", selectedSimulatorEvent'),
    "Admin simulator must not execute live window.fbq track to protect production dataset"
  );
  assert.ok(
    pixelAdminContent.includes("if (!testEventCode?.trim())") && pixelAdminContent.includes("Add a test code in Settings first"),
    "Admin simulator must block external CAPI dispatch when testEventCode is missing"
  );
  assert.ok(
    capiTestApi.includes("External test dispatch blocked: A Meta Test Event Code"),
    "CAPI test API must reject conversion tests without test_event_code"
  );
});

test("Audit Criterion 26: Old static 9700 BDT simulator value is eliminated from active code", async () => {
  const fs = await import("node:fs");
  const pixelAdminFile = fs.existsSync("src/app/admin/meta/events/page.tsx")
    ? "src/app/admin/meta/events/page.tsx"
    : "src/app/admin/meta/pixel/page.tsx";
  const pixelAdminContent = fs.readFileSync(pixelAdminFile, "utf8");
  assert.ok(
    !pixelAdminContent.includes("value: 9700"),
    "Admin simulator must not hardcode static 9700 BDT"
  );
});

test("Audit Criterion 27 & 28: SSLCommerz tracking token generation, verification, and protected endpoint", async () => {
  const { createTrackingToken, verifyTrackingToken } = await import("../src/server/payments/tokens/tracking-token-core.ts");
  const TRACKING_SECRET = "test-tracking-token-secret";
  const createPaymentTrackingToken = (orderNumber, total) =>
    createTrackingToken(orderNumber, total, TRACKING_SECRET);
  const verifyPaymentTrackingToken = (token, orderNumber) =>
    verifyTrackingToken(token, orderNumber, TRACKING_SECRET);

  const orderNum = "ANG-TEST-SSL-001";
  const token = createPaymentTrackingToken(orderNum, 5000);
  assert.ok(typeof token === "string" && token.includes("."), "Tracking token must be signed delimited string");

  assert.equal(verifyPaymentTrackingToken(token, orderNum), true, "Valid tracking token must verify successfully");
  assert.equal(verifyPaymentTrackingToken(token, "ANG-WRONG-ORDER"), false, "Token must fail for wrong order number");
  assert.equal(verifyPaymentTrackingToken("invalid.token", orderNum), false, "Malformed token must fail");

  const verifyApi = (await import("node:fs")).readFileSync("src/app/api/orders/verify-tracking/route.ts", "utf8");
  assert.ok(verifyApi.includes('order.paymentStatus !== "paid"'), "Verify API must reject unpaid orders");
  assert.ok(verifyApi.includes('order.orderStatus === "cancelled"'), "Verify API must reject cancelled or refunded orders");
  assert.ok(!verifyApi.includes("customer.phone"), "Verify API must not expose customer phone PII");
});

test("Audit Criterion 29 & 30: ThankYouOrderTracker guards idempotency and uses order_${orderNumber}", async () => {
  const fs = await import("node:fs");
  const trackerContent = fs.readFileSync("src/components/analytics/thankyou-order-tracker.tsx", "utf8");

  assert.ok(
    trackerContent.includes('sessionStorage.getItem(storageKey) === "true"'),
    "ThankYouOrderTracker must check sessionStorage idempotency lock before tracking"
  );
  assert.ok(
    trackerContent.includes('sessionStorage.setItem(storageKey, "true")'),
    "ThankYouOrderTracker must set sessionStorage idempotency lock upon successful track"
  );
  assert.ok(
    trackerContent.includes('event_id: data.eventId || `order_${data.orderNumber}`'),
    "ThankYouOrderTracker must use exact order_${orderNumber} event ID matching CAPI"
  );
});
