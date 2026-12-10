/**
 * Client-safe: reconciles a saved cart with live stock.
 *
 * A cart can sit for days. Meanwhile someone else may buy the last units, so
 * the stock limit saved when the item was added is stale. This pure function
 * takes a fresh stock snapshot and returns the cart as it should now be, plus
 * plain messages telling the shopper what changed.
 */
import type { CartItem } from "@/types/product";
import { DEFAULT_MAX_QTY } from "@/lib/storefront/stock";

export interface CartStockEntry {
  productId: number;
  name?: string;
  /** False when the product is out of stock. */
  inStock: boolean;
  /** Units available right now, or null when the product has no tracked stock. */
  available: number | null;
}

export interface CartStockResult {
  items: CartItem[];
  /** Plain messages for the shopper, one per product that changed. */
  notices: string[];
  /** True when the items array differs from the input (quantity, removal or limit). */
  changed: boolean;
}

export function reconcileCartWithStock(items: CartItem[], snapshot: CartStockEntry[]): CartStockResult {
  const byId = new Map(snapshot.map((entry) => [entry.productId, entry]));
  // How many units of each product are still unassigned, shared across its size/color lines.
  const remaining = new Map<number, number>();
  const notices: string[] = [];
  const noticed = new Set<number>();
  const next: CartItem[] = [];
  let changed = false;

  const notice = (productId: number, message: string) => {
    if (noticed.has(productId)) return;
    noticed.add(productId);
    notices.push(message);
  };

  for (const item of items) {
    const entry = byId.get(item.productId);
    const name = entry?.name || item.name;

    if (!entry) {
      notice(item.productId, `"${name}" is no longer available, so we removed it from your bag.`);
      changed = true;
      continue;
    }

    const tracked = typeof entry.available === "number" ? Math.max(0, Math.floor(entry.available)) : null;

    if (!entry.inStock || tracked === 0) {
      notice(item.productId, `"${name}" just sold out, so we removed it from your bag.`);
      changed = true;
      continue;
    }

    if (tracked === null) {
      const limit = DEFAULT_MAX_QTY;
      const quantity = Math.min(item.quantity, limit);
      if (quantity !== item.quantity || item.maxQuantity !== limit) changed = true;
      next.push({ ...item, quantity, maxQuantity: limit });
      continue;
    }

    const left = remaining.has(item.productId) ? (remaining.get(item.productId) as number) : tracked;
    const quantity = Math.min(item.quantity, left);
    remaining.set(item.productId, left - quantity);
    const maxQuantity = Math.min(DEFAULT_MAX_QTY, tracked);

    if (quantity <= 0) {
      notice(item.productId, `Only ${tracked} of "${name}" ${tracked === 1 ? "is" : "are"} left, so we updated your bag.`);
      changed = true;
      continue;
    }
    if (quantity !== item.quantity) {
      notice(item.productId, `Only ${tracked} of "${name}" ${tracked === 1 ? "is" : "are"} left, so we updated your bag.`);
      changed = true;
    }
    if (item.maxQuantity !== maxQuantity) changed = true;
    next.push({ ...item, quantity, maxQuantity });
  }

  return { items: changed ? next : items, notices, changed };
}
