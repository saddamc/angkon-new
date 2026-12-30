/**
 * Meta tracking consent (opt-out).
 *
 * Meta tracking (browser Pixel, Conversions API relay, server Purchase) is on
 * by default. It stops as soon as the visitor declines. The choice lives in a first-party
 * cookie so the server can read it on API requests. Safe to import from both
 * client and server code: browser-only helpers check for `window`.
 */

export const TRACKING_CONSENT_COOKIE = "angkon_tracking_consent";
export const TRACKING_CONSENT_EVENT = "angkon-tracking-consent";
/** One year; a declined choice is renewed on each visit (see facebook-pixel.tsx). */
export const TRACKING_CONSENT_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export type TrackingConsent = "granted" | "denied" | "unset";

export function parseTrackingConsent(value: string | null | undefined): TrackingConsent {
  const clean = String(value ?? "").trim().toLowerCase();
  if (clean === "granted") return "granted";
  if (clean === "denied") return "denied";
  return "unset";
}

/** True unless the visitor explicitly declined: "unset" and "granted" both allow tracking. */
export function hasTrackingConsent(value: string | null | undefined): boolean {
  return parseTrackingConsent(value) !== "denied";
}

/** Reads the visitor's choice in the browser. */
export function readTrackingConsent(): TrackingConsent {
  if (typeof document === "undefined") return "unset";
  try {
    const match = document.cookie.match(
      new RegExp(`(?:^|;\\s*)${TRACKING_CONSENT_COOKIE}=([^;]+)`)
    );
    return parseTrackingConsent(match ? decodeURIComponent(match[1]) : undefined);
  } catch {
    return "unset";
  }
}

/**
 * Removes the Meta cookies set before the visitor declined. The Pixel sets them
 * for the whole site (".example.com"), so each parent domain is cleared too.
 */
function removeMetaCookies(): void {
  const labels = (typeof location !== "undefined" && location.hostname ? location.hostname : "").split(".");
  const domains = labels.slice(0, -1).map((_, i) => `; domain=.${labels.slice(i).join(".")}`);
  for (const name of ["_fbp", "_fbc"]) {
    for (const domain of ["", ...domains]) {
      document.cookie = `${name}=; path=/; max-age=0${domain}`;
    }
  }
}

/** Stores the visitor's choice and tells listeners (the Pixel loader, the banner). */
export function writeTrackingConsent(choice: Exclude<TrackingConsent, "unset">): void {
  if (typeof document === "undefined") return;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie =
    `${TRACKING_CONSENT_COOKIE}=${choice}; path=/; max-age=${TRACKING_CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  if (choice === "denied") removeMetaCookies();
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent(TRACKING_CONSENT_EVENT, { detail: { consent: choice } }));
    } catch {
      /* ignore */
    }
  }
}

/** Asks the banner to open again (for a "Cookie settings" link). */
export function openTrackingConsentSettings(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(TRACKING_CONSENT_EVENT, { detail: { open: true } }));
  } catch {
    /* ignore */
  }
}
