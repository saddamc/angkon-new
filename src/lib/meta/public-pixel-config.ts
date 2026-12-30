import type { PixelConfig } from "@/components/analytics/facebook-pixel";

/**
 * The only pixel settings the browser may receive. The stored settings also hold
 * secret access tokens, and anything passed to a client component is printed in
 * the page source, so fields are listed here one by one.
 */
export function toPublicPixelConfig(settings: PixelConfig | null | undefined): PixelConfig | null {
  if (!settings) return null;
  return {
    enabled: settings.enabled,
    pixelId: settings.pixelId,
    testEventCode: settings.testEventCode,
    trackPageView: settings.trackPageView,
    trackViewContent: settings.trackViewContent,
    trackAddToCart: settings.trackAddToCart,
    trackInitiateCheckout: settings.trackInitiateCheckout,
    trackPurchase: settings.trackPurchase,
  };
}
