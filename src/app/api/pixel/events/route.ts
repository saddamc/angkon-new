import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { MetaEventLog } from "@/models/MetaEventLog";
import { getPixelSettings, DEFAULT_TENANT_ID } from "@/server/meta/pixel/pixel-settings";
import { sendMetaCapiEvent, extractClientIp } from "@/server/meta/capi/meta-capi";
import { clientIp, hashIp, rateLimitProgressive, createRateLimitResponse } from "@/server/security/rate-limit";
import { DEFAULT_STOREFRONT_SITE_URL, getServerConfig, resolveSiteUrlFromEnv } from "@/server/env/config";
import { getAppEnvironment } from "@/server/env/app-environment";
import { resolveSessionUserId } from "@/server/auth/auth";
import { User } from "@/models/User";
import { TRACKING_CONSENT_COOKIE, hasTrackingConsent } from "@/lib/tracking-consent";
import type { MetaCapiUserData } from "@/server/meta/capi/types";

export const dynamic = "force-dynamic";

/**
 * Identity of a signed-in customer for Meta matching (hashed later by the
 * event builder). Guests get nothing. Never throws: tracking must not fail
 * because the session lookup did.
 */
async function resolveSignedInIdentity(
  request: NextRequest
): Promise<Pick<MetaCapiUserData, "externalId" | "email" | "phone">> {
  try {
    const userId = await resolveSessionUserId(request);
    if (!userId) return {};
    const user = await User.findById(userId).select("email phone").lean<{ email?: string; phone?: string }>();
    return {
      externalId: userId,
      email: user?.email || undefined,
      phone: user?.phone || undefined,
    };
  } catch {
    return {};
  }
}

const ALLOWED_STANDARD_EVENTS = new Set([
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
  "Search",
  "Contact",
]);

/**
 * Public ingestion endpoint for storefront browser Pixel telemetry.
 * Stores verified browser events into the durable MetaEventLog collection.
 */
export async function POST(request: NextRequest) {
  // A local copy (next dev) shares the live database: never record its browser events.
  if (getAppEnvironment() === "development") {
    return NextResponse.json({ success: true, silenced: true, reason: "development" });
  }

  // Opt-out consent: a visitor who declined gets nothing stored here or forwarded to Meta.
  // Their product views are counted without identity by /api/product-counts.
  if (!hasTrackingConsent(request.cookies.get(TRACKING_CONSENT_COOKIE)?.value)) {
    return NextResponse.json({ success: true, silenced: true, reason: "no_consent" });
  }

  try {
    // 1. Check content-length to prevent unbounded payload abuse (< 16KB)
    const contentLength = request.headers.get("content-length");
    if (contentLength && parseInt(contentLength, 10) > 16384) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    // Per-IP cap on this unauthenticated write endpoint (fails open: tracking must never break checkout).
    const limit = await rateLimitProgressive(`pixel-events:ip:${hashIp(clientIp(request))}`, 120, 60).catch(
      () => null
    );
    if (limit && !limit.allowed) {
      return createRateLimitResponse(limit, "Too many events. Please slow down.");
    }

    // Content-Length can be absent/spoofed (chunked bodies), so enforce the cap on the real bytes.
    const rawBody = await request.text().catch(() => "");
    if (rawBody.length > 16384) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted JSON, validated field by field below
    let body: Record<string, any> | null = null;
    try {
      body = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      body = null;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const eventName = String(body.name || "").trim();
    if (!eventName || !ALLOWED_STANDARD_EVENTS.has(eventName)) {
      return NextResponse.json({ error: "Invalid or unsupported event name" }, { status: 400 });
    }

    // 2. Check store settings (tenant strictly locked to angkon-main)
    const settings = await getPixelSettings(DEFAULT_TENANT_ID);
    if (!settings.enabled) {
      return NextResponse.json({ success: true, silenced: true, reason: "tracking_disabled" });
    }

    // Respect event-level toggles
    if (eventName === "PageView" && settings.trackPageView === false) {
      return NextResponse.json({ success: true, silenced: true });
    }
    if (eventName === "ViewContent" && settings.trackViewContent === false) {
      return NextResponse.json({ success: true, silenced: true });
    }
    if (eventName === "AddToCart" && settings.trackAddToCart === false) {
      return NextResponse.json({ success: true, silenced: true });
    }
    if (eventName === "InitiateCheckout" && settings.trackInitiateCheckout === false) {
      return NextResponse.json({ success: true, silenced: true });
    }
    if (eventName === "Purchase" && settings.trackPurchase === false) {
      return NextResponse.json({ success: true, silenced: true });
    }

    const clientProvidedId =
      typeof body.eventId === "string" && body.eventId.trim().length > 0
        ? body.eventId.trim()
        : typeof body.parameters?.eventId === "string" && (body.parameters.eventId as string).trim().length > 0
        ? (body.parameters.eventId as string).trim()
        : typeof body.parameters?.event_id === "string" && (body.parameters.event_id as string).trim().length > 0
        ? (body.parameters.event_id as string).trim()
        : null;

    const rawEventId = clientProvidedId
      ? clientProvidedId
      : typeof body.parameters?.order_id === "string"
      ? `order_${body.parameters.order_id}`
      : `browser_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const eventId = String(rawEventId).trim().slice(0, 100);
    const url = typeof body.url === "string" ? body.url.slice(0, 500) : "/";
    // Only the code an admin set in Meta settings counts. A code sent by the
    // browser is ignored, so no visitor can divert live events to Test Events.
    const testEventCode = settings.testEventCode?.trim() || undefined;

    // Sanitize parameters: only allow safe e-commerce metrics (no passwords, tokens, PII)
    const sanitizedParams: Record<string, unknown> = {};
    if (body.parameters && typeof body.parameters === "object") {
      const p = body.parameters as Record<string, unknown>;
      if (typeof p.value === "number") sanitizedParams.value = p.value;
      if (typeof p.currency === "string") sanitizedParams.currency = p.currency;
      if (p.order_id) sanitizedParams.order_id = String(p.order_id);
      if (typeof p.num_items === "number") sanitizedParams.num_items = p.num_items;
      if (typeof p.content_name === "string") sanitizedParams.content_name = p.content_name.slice(0, 150);
      if (typeof p.content_type === "string") sanitizedParams.content_type = p.content_type.slice(0, 50);
      if (Array.isArray(p.content_ids)) sanitizedParams.content_ids = p.content_ids.slice(0, 10);
      if (Array.isArray(p.contents)) {
        sanitizedParams.contents = p.contents.slice(0, 20).map((c: unknown) => {
          if (c && typeof c === "object") {
            const item = c as Record<string, unknown>;
            return {
              id: String(item.id || "").trim().slice(0, 50),
              quantity: typeof item.quantity === "number" ? item.quantity : 1,
              ...(typeof item.item_price === "number" ? { item_price: item.item_price } : {}),
            };
          }
          return { id: String(c || "").trim().slice(0, 50), quantity: 1 };
        });
      }
    }

    await connectToDatabase();

    // Check if matching server event already exists for deduplication
    const matchingServerEvent = await MetaEventLog.findOne({
      tenantId: DEFAULT_TENANT_ID,
      eventId,
      source: "server",
    }).lean();

    const isDeduplicated = Boolean(matchingServerEvent);

    const doc = await MetaEventLog.findOneAndUpdate(
      { tenantId: DEFAULT_TENANT_ID, eventId, source: "browser" },
      {
        $set: {
          tenantId: DEFAULT_TENANT_ID,
          eventName,
          eventId,
          source: "browser",
          status: "accepted",
          eventTime: Math.floor(Date.now() / 1000),
          url,
          parameters: sanitizedParams,
          testEventCode,
          isDeduplicated,
          orderId: sanitizedParams.order_id ? String(sanitizedParams.order_id) : undefined,
        },
      },
      { upsert: true, new: true, returnDocument: "after", setDefaultsOnInsert: true }
    );

    // Public site address, not request.nextUrl.origin: behind Coolify that is the
    // container's own address (0.0.0.0:3000), which Meta can't match to the domain.
    const siteUrl = resolveSiteUrlFromEnv();
    const origin = siteUrl.includes("localhost") ? DEFAULT_STOREFRONT_SITE_URL : siteUrl;

    // Resolve fbc and fbp from cookies, body payload, or URL parameters
    const fbp =
      request.cookies.get("_fbp")?.value ||
      (typeof (body as Record<string, unknown>).fbp === "string"
        ? ((body as Record<string, unknown>).fbp as string).trim()
        : undefined);
    let fbc =
      request.cookies.get("_fbc")?.value ||
      (typeof (body as Record<string, unknown>).fbc === "string"
        ? ((body as Record<string, unknown>).fbc as string).trim()
        : undefined);

    // Fallback: If fbc was not in cookies or body, extract fbclid from url
    if (!fbc && url) {
      try {
        const parsedUrl = new URL(url, origin);
        const fbclid = parsedUrl.searchParams.get("fbclid");
        if (fbclid && fbclid.trim()) {
          fbc = `fb.1.${Date.now()}.${fbclid.trim()}`;
        }
      } catch {
        // ignore url parsing error
      }
    }

    // If matching server event exists, update it to reflect deduplication pairing
    if (isDeduplicated) {
      await MetaEventLog.updateOne(
        { tenantId: DEFAULT_TENANT_ID, eventId, source: "server" },
        { $set: { isDeduplicated: true } }
      ).catch(() => {});
    } else if (
      eventName !== "Purchase" &&
      settings.enabled &&
      settings.capiAccessToken
    ) {
      // For PageView, require a client-provided eventId to ensure strict 1:1 Browser-CAPI pairing.
      // If a PageView arrives without an eventId, skip CAPI forwarding to prevent deduplication failure.
      if (eventName === "PageView" && !clientProvidedId) {
        console.warn(
          "[Meta Ingest] PageView telemetry received without client-provided eventId; skipping paired CAPI forwarding to prevent deduplication mismatch."
        );
      } else {
        // For standard storefront events (PageView, AddToCart, ViewContent, InitiateCheckout),
        // forward to Meta Conversions API (CAPI) on the server side so Meta receives both
        // Browser and Server copies with identical event_name and event_id for full deduplication.
        // Purchase is handled authoritatively by /api/orders upon verified order creation.
        const clientIp = extractClientIp(request);
        const clientUserAgent = request.headers.get("user-agent") || undefined;
        const identity = await resolveSignedInIdentity(request);

        try {
          await sendMetaCapiEvent(
            {
              eventName,
              eventId,
              eventSourceUrl: `${origin}${url}`,
              actionSource: "website",
              // PageView is standard non-monetary: no currency, no value, no ecommerce customData
              customData: eventName === "PageView" ? undefined : sanitizedParams,
              userData: {
                clientIp,
                clientUserAgent,
                fbp,
                fbc,
                ...identity,
              },
              testEventCode,
              tenantId: DEFAULT_TENANT_ID,
            },
            settings.capiAccessToken,
            settings.pixelId
          );
        } catch (err) {
          console.warn(`[Meta Ingest] CAPI forward failed for ${eventName}:`, err);
        }
      }
    }

    const response = NextResponse.json({
      success: true,
      eventId,
      deduplicated: isDeduplicated,
      id: doc?._id ? String(doc._id) : eventId,
    });

    if (fbc && !request.cookies.get("_fbc")) {
      response.cookies.set("_fbc", fbc, {
        maxAge: 90 * 24 * 60 * 60,
        path: "/",
        sameSite: "lax",
        secure: getServerConfig().env.nodeEnvIsProduction,
      });
    }

    return response;
  } catch (error) {
    console.warn("[Meta Ingest] Ingestion warning:", error);
    return NextResponse.json({ error: "Ingestion failed" }, { status: 500 });
  }
}
