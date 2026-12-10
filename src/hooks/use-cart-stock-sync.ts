"use client";

import { useCallback, useEffect, useRef } from "react";
import { useCartStore } from "@/store/cart-store";
import type { CartStockEntry } from "@/lib/storefront/cart-stock";

const MIN_GAP_MS = 15_000;

/**
 * Asks the server for live stock of everything in the cart and fixes the cart:
 * sold-out items are removed and quantities are lowered to what is left.
 * Returns the messages for what changed, or null when the check could not run
 * (offline or a server error). A failed check never changes the cart.
 */
export async function refreshCartStock(): Promise<string[] | null> {
  const { items, applyStockSnapshot } = useCartStore.getState();
  if (items.length === 0) return [];
  try {
    const response = await fetch("/api/cart/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: items.map((item) => ({ productId: item.productId, slug: item.slug })),
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json().catch(() => null)) as { items?: CartStockEntry[] } | null;
    if (!data || !Array.isArray(data.items)) return null;
    return applyStockSnapshot(data.items);
  } catch {
    return null;
  }
}

/** Keeps the cart honest while a cart screen is open: on open and when the tab regains focus. */
export function useCartStockSync(active = true) {
  const hasItems = useCartStore((state) => state.items.length > 0);
  const lastRun = useRef(0);

  const run = useCallback(() => {
    const now = Date.now();
    if (now - lastRun.current < MIN_GAP_MS) return;
    lastRun.current = now;
    void refreshCartStock();
  }, []);

  useEffect(() => {
    if (!active || !hasItems) return;
    run();
    const onFocus = () => run();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, hasItems, run]);
}
