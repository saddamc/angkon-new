"use client";

import { useEffect, useMemo, useRef, useState, Suspense } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { pageview, logEventTelemetry, generateEventId, getOrCreateFbc, clearPendingPixelEvents } from "@/lib/fpixel";

export interface PixelConfig {
  enabled: boolean;
  pixelId: string;
  testEventCode?: string;
  trackPageView?: boolean;
  trackViewContent?: boolean;
  trackAddToCart?: boolean;
  trackInitiateCheckout?: boolean;
  trackPurchase?: boolean;
}

function FacebookPixelNavigationTracker({
  pixelId,
  testEventCode,
  eventsConfig,
}: {
  pixelId: string;
  testEventCode?: string;
  eventsConfig: {
    trackPageView: boolean;
    trackViewContent: boolean;
    trackAddToCart: boolean;
    trackInitiateCheckout: boolean;
    trackPurchase: boolean;
  };
}) {
  const pathname = usePathname();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.__angkon_meta_test_code = testEventCode || undefined;
      window.__angkon_pixel_events_config = eventsConfig;
    }
  }, [testEventCode, eventsConfig]);

  useEffect(() => {
    if (!pixelId) return;
    if (eventsConfig.trackPageView === false) return;
    if (!pathname || pathname.startsWith("/admin") || pathname.startsWith("/api")) return;

    // The base Script tag already fires the initial PageView on page load.
    // Record initial path on mount and do not fire a duplicate.
    if (lastTrackedPath.current === null) {
      lastTrackedPath.current = pathname;
      return;
    }

    // Only track subsequent client-side route navigations when the pathname actually changes
    if (lastTrackedPath.current === pathname) {
      return;
    }

    lastTrackedPath.current = pathname;
    const navPvId = generateEventId("pv");
    pageview(navPvId);
  }, [pathname, pixelId, eventsConfig.trackPageView]);

  return null;
}

export function FacebookPixel({ initialConfig }: { initialConfig?: PixelConfig | null }) {
  // Initialize with server-provided config if available
  const [config, setConfig] = useState<PixelConfig | null>(() => {
    if (!initialConfig) return null;
    return {
      enabled: Boolean(initialConfig.enabled),
      pixelId: (initialConfig.pixelId || "").trim(),
      testEventCode: initialConfig.testEventCode || "",
      trackPageView: initialConfig.trackPageView !== false,
      trackViewContent: initialConfig.trackViewContent !== false,
      trackAddToCart: initialConfig.trackAddToCart !== false,
      trackInitiateCheckout: initialConfig.trackInitiateCheckout !== false,
      trackPurchase: initialConfig.trackPurchase !== false,
    };
  });

  // Re-fetch live config from database on client mount (bypasses Next.js static build caches)
  useEffect(() => {
    let ignore = false;
    fetch("/api/pixel/config", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((live) => {
        if (!ignore && live) {
          setConfig({
            enabled: Boolean(live.enabled),
            pixelId: String(live.pixelId || "").trim(),
            testEventCode: live.testEventCode || "",
            trackPageView: live.events?.trackPageView !== false && live.events?.pageView !== false,
            trackViewContent: live.events?.trackViewContent !== false && live.events?.viewContent !== false,
            trackAddToCart: live.events?.trackAddToCart !== false && live.events?.addToCart !== false,
            trackInitiateCheckout: live.events?.trackInitiateCheckout !== false && live.events?.initiateCheckout !== false,
            trackPurchase: live.events?.trackPurchase !== false && live.events?.purchase !== false,
          });
        }
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, []);

  const activePixelId = (config ? config.pixelId : (initialConfig?.pixelId || "")).trim();
  // The pixel ID is interpolated into an inline <script>, so it must be a plain
  // numeric identifier. A value containing a quote or `</script>` would let the
  // stored string break out of the script element and run as markup, so an
  // invalid ID disables tracking rather than being injected.
  const safePixelId = /^\d{5,20}$/.test(activePixelId) ? activePixelId : "";
  const isEnabled = config ? Boolean(config.enabled && safePixelId) : Boolean(initialConfig?.enabled && safePixelId);

  const testEventCode = config?.testEventCode?.trim() || initialConfig?.testEventCode?.trim();
  const eventsConfig = useMemo(() => ({
    trackPageView: (config?.trackPageView ?? initialConfig?.trackPageView) !== false,
    trackViewContent: (config?.trackViewContent ?? initialConfig?.trackViewContent) !== false,
    trackAddToCart: (config?.trackAddToCart ?? initialConfig?.trackAddToCart) !== false,
    trackInitiateCheckout: (config?.trackInitiateCheckout ?? initialConfig?.trackInitiateCheckout) !== false,
    trackPurchase: (config?.trackPurchase ?? initialConfig?.trackPurchase) !== false,
  }), [
    config?.trackPageView,
    config?.trackViewContent,
    config?.trackAddToCart,
    config?.trackInitiateCheckout,
    config?.trackPurchase,
    initialConfig?.trackPageView,
    initialConfig?.trackViewContent,
    initialConfig?.trackAddToCart,
    initialConfig?.trackInitiateCheckout,
    initialConfig?.trackPurchase,
  ]);

  // Synchronize client-side global tracking flags & Meta consent
  useEffect(() => {
    if (typeof window !== "undefined") {
      getOrCreateFbc(); // Instantly capture fbclid from URL and preserve _fbc cookie
      // Left unset until the settings are known, so that early events are held
      // instead of dropped.
      if (config) {
        window.__angkon_meta_enabled = isEnabled;
        if (!isEnabled) clearPendingPixelEvents();
      }
      window.__angkon_pixel_events_config = eventsConfig;
      window.__angkon_meta_test_code = testEventCode || undefined;

      // Synchronize Meta tracking consent
      if (typeof window.fbq === "function") {
        try {
          if (isEnabled) {
            window.fbq("consent", "grant");
          } else {
            window.fbq("consent", "revoke");
          }
        } catch {
          // ignore
        }
      }
    }
  }, [isEnabled, config, eventsConfig, testEventCode]);

  // If master tracking is paused or pixel ID is empty, completely suppress script
  if (!isEnabled || !safePixelId) {
    return null;
  }

  return (
    <>
      <Suspense fallback={null}>
        <FacebookPixelNavigationTracker
          pixelId={safePixelId}
          testEventCode={testEventCode}
          eventsConfig={eventsConfig}
        />
      </Suspense>

      {/* Meta Pixel Base Initialization */}
      <Script
        id="facebook-pixel"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            var initialPvId = 'pv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
            window.__angkon_initial_pv_id = initialPvId;
            fbq('set', 'autoConfig', false, '${safePixelId}');
            fbq('init', '${safePixelId}');
            ${
              eventsConfig.trackPageView
                ? `if (!window.location.pathname.startsWith('/admin') && !window.location.pathname.startsWith('/api')) {
                     fbq('track', 'PageView', {}, { eventID: initialPvId });
                   }`
                : ""
            }
            window.dispatchEvent(new Event('meta-pixel-ready'));
          `,
        }}
        onLoad={() => {
          if (
            eventsConfig.trackPageView &&
            typeof window !== "undefined" &&
            !window.location.pathname.startsWith("/admin") &&
            !window.location.pathname.startsWith("/api")
          ) {
            const initialPvId = window.__angkon_initial_pv_id;
            if (initialPvId && !window.__angkon_initial_pv_telemetry_sent) {
              window.__angkon_initial_pv_telemetry_sent = true;
              logEventTelemetry("PageView", { eventId: initialPvId }, testEventCode);
            }
          }
        }}
      />

      {/* Fallback for users/crawlers with JavaScript disabled */}
      {eventsConfig.trackPageView && (
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src={`https://www.facebook.com/tr?id=${safePixelId}&ev=PageView&noscript=1`}
            alt=""
          />
        </noscript>
      )}
    </>
  );
}

export default FacebookPixel;
