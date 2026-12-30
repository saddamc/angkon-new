import { normalizeMetaContentId, normalizeMetaContentIds } from "@/lib/meta/meta-product-id";
import { readTrackingConsent } from "@/lib/tracking-consent";
import { countForDeclinedVisitor } from "@/lib/anonymous-product-count";
import { getPublicPixelId } from "@/lib/public-env";

export const FB_PIXEL_ID = getPublicPixelId();

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fbq?: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _fbq?: any;
    __angkon_meta_enabled?: boolean;
    __angkon_meta_test_code?: string;
    __angkon_initial_pv_id?: string;
    __angkon_initial_pv_telemetry_sent?: boolean;
    __angkon_pixel_events_config?: {
      trackPageView?: boolean;
      trackViewContent?: boolean;
      trackAddToCart?: boolean;
      trackInitiateCheckout?: boolean;
      trackPurchase?: boolean;
    };
  }
}

function getActiveTestEventCode(): string | undefined {
  if (typeof window === "undefined") return undefined;
  if (window.__angkon_meta_test_code?.trim()) {
    return window.__angkon_meta_test_code.trim();
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("test_event_code");
    if (code?.trim()) return code.trim();
  } catch {
    // Ignore URL parsing errors
  }
  return undefined;
}

export function getOrCreateFbc(): string | undefined {
  if (typeof window === "undefined") return undefined;
  if (readTrackingConsent() === "denied") return undefined;
  // 1. Check if _fbc cookie already exists
  try {
    const cookieMatch = document.cookie.match(/(?:^|;\s*)_fbc=([^;]+)/);
    if (cookieMatch && cookieMatch[1]) {
      return decodeURIComponent(cookieMatch[1]);
    }
  } catch {
    // ignore
  }

  // 2. Check if fbclid is present in the URL query string
  try {
    const params = new URLSearchParams(window.location.search);
    const fbclid = params.get("fbclid");
    if (fbclid && fbclid.trim()) {
      const fbc = `fb.1.${Date.now()}.${fbclid.trim()}`;
      // Persist for 90 days per Meta recommendation
      const maxAge = 90 * 24 * 60 * 60;
      document.cookie = `_fbc=${encodeURIComponent(fbc)}; path=/; max-age=${maxAge}; SameSite=Lax`;
      return fbc;
    }
  } catch {
    // ignore URL parsing errors
  }
  return undefined;
}

export function getFbp(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const cookieMatch = document.cookie.match(/(?:^|;\s*)_fbp=([^;]+)/);
    if (cookieMatch && cookieMatch[1]) {
      return decodeURIComponent(cookieMatch[1]);
    }
  } catch {
    // ignore
  }
  return undefined;
}

export function logEventTelemetry(name: string, payload: Record<string, unknown>, testCode?: string) {
  if (typeof window === "undefined") return;
  if (window.__angkon_meta_enabled === false) return;

  const cfg = window.__angkon_pixel_events_config;
  if (cfg) {
    if (name === "PageView" && (cfg.trackPageView === false || (cfg as Record<string, unknown>).pageView === false)) return;
    if (name === "ViewContent" && (cfg.trackViewContent === false || (cfg as Record<string, unknown>).viewContent === false)) return;
    if (name === "AddToCart" && (cfg.trackAddToCart === false || (cfg as Record<string, unknown>).addToCart === false)) return;
    if (name === "InitiateCheckout" && (cfg.trackInitiateCheckout === false || (cfg as Record<string, unknown>).initiateCheckout === false)) return;
    if (name === "Purchase" && (cfg.trackPurchase === false || (cfg as Record<string, unknown>).purchase === false)) return;
  }

  const url = window.location.pathname + window.location.search;

  // Local window event dispatch for live UI updates
  try {
    window.dispatchEvent(
      new CustomEvent("angkon_meta_event", {
        detail: {
          name,
          parameters: payload,
          url,
          testEventCode: testCode,
          timestamp: new Date().toISOString(),
        },
      })
    );
  } catch {
    // Ignore event dispatch errors
  }

  // Non-blocking telemetry to server event buffer
  try {
    const fbc = getOrCreateFbc();
    const fbp = getFbp();

    const data = JSON.stringify({
      name,
      parameters: payload,
      url,
      // No test code here: the server only honours the one set in Meta settings.
      source: "browser",
      fbc,
      fbp,
      eventId:
        typeof payload.eventId === "string"
          ? payload.eventId
          : typeof payload.event_id === "string"
          ? payload.event_id
          : undefined,
    });

    if (navigator.sendBeacon) {
      const blob = new Blob([data], { type: "application/json" });
      navigator.sendBeacon("/api/pixel/events", blob);
    } else {
      fetch("/api/pixel/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: data,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Ignore logging errors so customer checkout is never affected
  }
}

/**
 * Generates a stable event ID for deterministic browser & server deduplication.
 */
export function generateEventId(prefix = "ev"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

/**
 * Fires a standard Meta PageView event.
 */
export function pageview(eventId?: string): string | undefined {
  if (typeof window !== "undefined") {
    if (window.__angkon_meta_enabled === false) return undefined;
    if (window.location.pathname.startsWith("/admin") || window.location.pathname.startsWith("/api")) return undefined;
  }
  const cfg = typeof window !== "undefined" ? window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackPageView === false || (cfg as Record<string, unknown>).pageView === false)) {
    return undefined;
  }
  const effectiveEventId = eventId || generateEventId("pv");
  if (typeof window !== "undefined" && typeof window.fbq === "function") {
    // Standard parameterless Meta PageView paired with deterministic eventID
    window.fbq("track", "PageView", {}, { eventID: effectiveEventId });
    const testCode = getActiveTestEventCode();
    logEventTelemetry("PageView", { eventId: effectiveEventId }, testCode);
  }
  return effectiveEventId;
}

/**
 * Events can fire before the Pixel script has loaded (a direct load or refresh
 * of a page). They are held here and sent when the script announces itself.
 */
export const PIXEL_READY_EVENT = "meta-pixel-ready";
const pendingPixelEvents: Array<() => void> = [];
let waitingForPixel = false;

function sendWhenPixelReady(send: () => void) {
  if (pendingPixelEvents.length < 50) pendingPixelEvents.push(send);
  if (waitingForPixel) return;
  waitingForPixel = true;
  window.addEventListener(
    PIXEL_READY_EVENT,
    () => {
      waitingForPixel = false;
      pendingPixelEvents.splice(0).forEach((run) => run());
    },
    { once: true }
  );
}

/**
 * Sends the server copy of the first PageView. The inline Pixel script sends the
 * browser copy and leaves its event ID on window, so Meta counts the pair once.
 */
export function sendInitialPageView(testCode?: string) {
  const eventId = window.__angkon_initial_pv_id;
  if (!eventId || window.__angkon_initial_pv_telemetry_sent) return;
  window.__angkon_initial_pv_telemetry_sent = true;
  logEventTelemetry("PageView", { eventId }, testCode);
}

/** Forget held events, for when tracking turns out to be off. */
export function clearPendingPixelEvents() {
  pendingPixelEvents.length = 0;
}

/**
 * Fires custom or standard events with parameters and optional eventID for Meta CAPI deduplication.
 */
export function event(
  name: string,
  options: Record<string, unknown> = {},
  eventId?: string
) {
  if (typeof window !== "undefined" && window.__angkon_meta_enabled === false) {
    return;
  }
  const cfg = typeof window !== "undefined" ? window.__angkon_pixel_events_config : undefined;
  if (cfg) {
    if (name === "PageView" && (cfg.trackPageView === false || (cfg as Record<string, unknown>).pageView === false)) return;
    if (name === "ViewContent" && (cfg.trackViewContent === false || (cfg as Record<string, unknown>).viewContent === false)) return;
    if (name === "AddToCart" && (cfg.trackAddToCart === false || (cfg as Record<string, unknown>).addToCart === false)) return;
    if (name === "InitiateCheckout" && (cfg.trackInitiateCheckout === false || (cfg as Record<string, unknown>).initiateCheckout === false)) return;
    if (name === "Purchase" && (cfg.trackPurchase === false || (cfg as Record<string, unknown>).purchase === false)) return;
  }
  if (typeof window !== "undefined" && typeof window.fbq !== "function") {
    // Re-running later applies the same enabled and per-event checks again.
    sendWhenPixelReady(() => event(name, options, eventId));
    return;
  }
  if (typeof window !== "undefined" && typeof window.fbq === "function") {
    const testCode = getActiveTestEventCode();
    const normalizedOptions: Record<string, unknown> = { ...options };

    // Keep browser content_ids byte-for-byte aligned with the catalog feed and CAPI.
    if (Array.isArray(normalizedOptions.content_ids)) {
      normalizedOptions.content_ids = normalizeMetaContentIds(normalizedOptions.content_ids);
    }

    // The Pixel ignores a test_event_code parameter (browser test events come
    // from the Test Events tool), so it is not added to the event's data.
    const finalPayload = { ...normalizedOptions };

    if (eventId) {
      window.fbq("track", name, finalPayload, { eventID: eventId });
    } else {
      window.fbq("track", name, finalPayload);
    }

    logEventTelemetry(name, { ...finalPayload, ...(eventId ? { eventId } : {}) }, testCode);
  }
}

/* ──────────────────────────────────────────────────────────────────────────
 * Standard E-Commerce Events
 * ────────────────────────────────────────────────────────────────────────── */

export interface ViewContentParams {
  content_name: string;
  content_category?: string;
  content_ids?: (string | number)[];
  content_type?: string;
  value?: number;
  currency?: string;
  event_id?: string;
}

export function trackViewContent(params: ViewContentParams) {
  if (countForDeclinedVisitor("view", params.content_ids)) return;
  if (typeof window !== "undefined" && window.__angkon_meta_enabled === false) {
    return;
  }
  const cfg = typeof window !== "undefined" ? window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackViewContent === false || (cfg as Record<string, unknown>).viewContent === false)) {
    return;
  }
  const eventId = params.event_id || generateEventId("view");
  event(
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

export interface AddToCartParams {
  content_name: string;
  content_ids?: (string | number)[];
  content_type?: string;
  contents?: Array<{ id: string | number; quantity: number; item_price?: number }>;
  value?: number;
  currency?: string;
  event_id?: string;
}

export function trackAddToCart(params: AddToCartParams) {
  if (countForDeclinedVisitor("cart", params.content_ids)) return;
  if (typeof window !== "undefined" && window.__angkon_meta_enabled === false) {
    return;
  }
  const cfg = typeof window !== "undefined" ? window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackAddToCart === false || (cfg as Record<string, unknown>).addToCart === false)) {
    return;
  }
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

  event(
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

export interface InitiateCheckoutParams {
  num_items: number;
  value: number;
  currency?: string;
  content_ids?: (string | number)[];
  event_id?: string;
  /**
   * Fire at most once per browser session for this key (for example a
   * signature of the cart), so reloading /checkout does not count again.
   */
  once_key?: string;
}

const INITIATE_CHECKOUT_ONCE_PREFIX = "angkon_meta_ic_fired_";

/** Stable signature of a cart: same items and quantities give the same key. */
export function checkoutCartSignature(
  items: Array<{ productId: string | number; quantity: number; size?: string; color?: string }>
): string {
  return items
    .map((item) => `${item.productId}:${item.size ?? ""}:${item.color ?? ""}:${item.quantity}`)
    .sort()
    .join("|");
}

export function trackInitiateCheckout(params: InitiateCheckoutParams) {
  if (typeof window !== "undefined" && window.__angkon_meta_enabled === false) {
    return;
  }
  const cfg = typeof window !== "undefined" ? window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackInitiateCheckout === false || (cfg as Record<string, unknown>).initiateCheckout === false)) {
    return;
  }
  if (params.once_key && typeof window !== "undefined") {
    const storageKey = `${INITIATE_CHECKOUT_ONCE_PREFIX}${params.once_key}`;
    try {
      if (sessionStorage.getItem(storageKey) === "true") return;
      sessionStorage.setItem(storageKey, "true");
    } catch {
      /* storage unavailable: fall through and track */
    }
  }
  const eventId = params.event_id || generateEventId("checkout");
  event(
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

export interface PurchaseParams {
  order_id: string | number;
  value: number;
  currency?: string;
  num_items?: number;
  content_ids?: (string | number)[];
  contents?: Array<{ id: string | number; quantity: number; item_price?: number }>;
  event_id?: string;
}

/**
 * Tracks a purchase conversion with deduplication eventID and idempotency lock
 * to prevent duplicate purchase counting on page refresh or back navigation.
 */
export function trackPurchase(params: PurchaseParams) {
  if (typeof window !== "undefined" && window.__angkon_meta_enabled === false) {
    return;
  }
  const cfg = typeof window !== "undefined" ? window.__angkon_pixel_events_config : undefined;
  if (cfg && (cfg.trackPurchase === false || (cfg as Record<string, unknown>).purchase === false)) {
    return;
  }
  const orderIdStr = String(params.order_id || "").trim();
  const eventId = params.event_id || (orderIdStr ? `order_${orderIdStr}` : undefined);

  // Client-side deduplication lock: only fire once per unique order in this session
  if (typeof window !== "undefined" && orderIdStr) {
    const sessionKey = `angkon_meta_purchase_fired_${orderIdStr}`;
    try {
      if (sessionStorage.getItem(sessionKey) === "true") {
        return; // Already tracked for this order, safely skip duplicate
      }
      sessionStorage.setItem(sessionKey, "true");
    } catch {
      /* ignore storage access restrictions */
    }
  }

  event(
    "Purchase",
    {
      order_id: orderIdStr,
      value: params.value,
      currency: params.currency || "BDT",
      num_items: params.num_items ?? 1,
      content_ids: params.content_ids || [],
      ...(Array.isArray(params.contents) && params.contents.length > 0 ? { contents: params.contents } : {}),
      content_type: "product",
    },
    eventId
  );
}
