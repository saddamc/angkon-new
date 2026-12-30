import { readTrackingConsent } from "@/lib/tracking-consent";

/**
 * Counts a product view or cart addition for a visitor who turned Meta cookies
 * off. Only "this product, one more view" reaches our own server: no cookies, no
 * id for the visitor, and nothing goes to Meta. Everyone else is already in the
 * event log, so nothing is sent for them. Returns true when the visitor declined.
 */
export function countForDeclinedVisitor(kind: "view" | "cart", productIds: (string | number)[] = []): boolean {
  if (readTrackingConsent() !== "denied") return false;
  for (const productId of productIds) {
    try {
      fetch("/api/product-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, productId }),
        credentials: "omit",
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Counting must never affect shopping.
    }
  }
  return true;
}
