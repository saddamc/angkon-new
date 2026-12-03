/**
 * Client- and server-safe accessors for build-time inlined NEXT_PUBLIC_* env vars.
 *
 * Next.js only replaces direct static `process.env.NEXT_PUBLIC_*` member expressions
 * in browser bundles, so every public variable here is read explicitly without
 * dynamic indexing or destructuring `process.env`.
 */

export const DEFAULT_STOREFRONT_URL = "https://www.angkon.net";
export const DEFAULT_APEX_URL = "https://angkon.net";

function normalizeBaseUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed ? trimmed.replace(/\/+$/, "") : "";
}

/** Canonical storefront URL for browser metadata, product links, and feeds. */
export function getPublicSiteUrl(fallback: string = DEFAULT_STOREFRONT_URL): string {
  return (
    normalizeBaseUrl(process.env.NEXT_PUBLIC_SITE_URL) ||
    normalizeBaseUrl(process.env.NEXT_PUBLIC_BASE_URL) ||
    normalizeBaseUrl(process.env.NEXT_PUBLIC_APP_URL) ||
    fallback
  );
}

/** Public Meta Pixel ID configured at build/runtime via NEXT_PUBLIC_* aliases. */
export function getPublicPixelId(): string {
  return (
    process.env.NEXT_PUBLIC_FACEBOOK_PIXEL_ID?.trim() ||
    process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ||
    ""
  );
}

/** Whether Meta Marketing / Admin routes are enabled for UI navigation. */
export function isPublicMetaRoutesEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DISABLE_META_ROUTES?.trim().toLowerCase() !== "true";
}

export function getPublicCloudinaryCloudName(): string {
  return process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim() || "";
}

export function getPublicCloudinaryDeliveryDomain(): string {
  return process.env.NEXT_PUBLIC_CLOUDINARY_DELIVERY_DOMAIN?.trim() || "";
}
