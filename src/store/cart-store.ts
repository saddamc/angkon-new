"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { CartItem } from "@/types/product";
import { resolveStoredItemImages } from "@/lib/storefront/live-product-images";
import { DEFAULT_MAX_QTY } from "@/lib/storefront/stock";
import { reconcileCartWithStock, type CartStockEntry } from "@/lib/storefront/cart-stock";

interface CartState {
  items: CartItem[];
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  /** Returns how many units were actually added (0 when the stock limit is already reached). */
  addItem: (item: CartItem) => number;
  removeItem: (productId: number, size?: string, color?: string) => void;
  updateQuantity: (productId: number, size: string | undefined, quantity: number, color?: string) => void;
  syncItemImages: (imageMap: Map<string, string>) => void;
  /** Messages from the last live-stock check (sold out, quantity lowered). Not saved. */
  stockNotices: string[];
  /** Applies live stock to the cart. Returns the messages for what changed. */
  applyStockSnapshot: (snapshot: CartStockEntry[]) => string[];
  dismissStockNotices: () => void;
  clearCart: () => void;
  itemCount: () => number;
  subtotal: () => number;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      isOpen: false,
      stockNotices: [],
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      addItem: (item) => {
        const limit = item.maxQuantity ?? DEFAULT_MAX_QTY;
        const itemColor = (item.color || "").trim().toLowerCase();
        const itemSize = (item.size || "").trim();
        const sameLine = (cartItem: CartItem) =>
          cartItem.productId === item.productId &&
          (cartItem.size || "").trim() === itemSize &&
          (cartItem.color || "").trim().toLowerCase() === itemColor;

        const items = get().items;
        const existing = items.find(sameLine);
        // Stock is per product, so other sizes/colors of the same product share it.
        const inOtherLines = items
          .filter((cartItem) => cartItem.productId === item.productId && !sameLine(cartItem))
          .reduce((sum, cartItem) => sum + cartItem.quantity, 0);
        const room = Math.max(0, limit - inOtherLines);
        const before = existing ? existing.quantity : 0;
        const after = Math.min(room, before + Math.max(1, item.quantity));
        const added = Math.max(0, after - before);

        if (added === 0) return 0;

        if (existing) {
          set((state) => ({
            items: state.items.map((cartItem) =>
              sameLine(cartItem) ? { ...cartItem, ...item, quantity: after } : cartItem,
            ),
            isOpen: true,
          }));
        } else {
          set((state) => ({ items: [...state.items, { ...item, quantity: after }], isOpen: true }));
        }
        return added;
      },
      removeItem: (productId, size, color) => {
        const targetColor = color !== undefined ? color.trim().toLowerCase() : undefined;
        const targetSize = size !== undefined ? size.trim() : undefined;
        set((state) => ({
          items: state.items.filter((item) => {
            const matchesId = item.productId === productId;
            const matchesSize = targetSize === undefined || (item.size || "").trim() === targetSize;
            const matchesColor = targetColor === undefined || (item.color || "").trim().toLowerCase() === targetColor;
            return !(matchesId && matchesSize && matchesColor);
          }),
        }));
      },
      updateQuantity: (productId, size, quantity, color) => {
        const targetColor = color !== undefined ? color.trim().toLowerCase() : undefined;
        const targetSize = size !== undefined ? size.trim() : undefined;
        set((state) => ({
          items: state.items.map((item) => {
            const matchesId = item.productId === productId;
            const matchesSize = targetSize === undefined || (item.size || "").trim() === targetSize;
            const matchesColor = targetColor === undefined || (item.color || "").trim().toLowerCase() === targetColor;
            if (!(matchesId && matchesSize && matchesColor)) return item;
            const inOtherLines = state.items
              .filter((other) => other !== item && other.productId === productId)
              .reduce((sum, other) => sum + other.quantity, 0);
            const room = Math.max(1, (item.maxQuantity ?? DEFAULT_MAX_QTY) - inOtherLines);
            return { ...item, quantity: Math.min(room, Math.max(1, quantity)) };
          }),
        }));
      },
      syncItemImages: (imageMap) => {
        const current = get().items;
        const { items, changed } = resolveStoredItemImages(current, imageMap);
        if (changed) set({ items });
      },
      applyStockSnapshot: (snapshot) => {
        const result = reconcileCartWithStock(get().items, snapshot);
        if (result.changed) set({ items: result.items });
        if (result.notices.length > 0) set({ stockNotices: result.notices });
        return result.notices;
      },
      dismissStockNotices: () => set({ stockNotices: [] }),
      clearCart: () => set({ items: [] }),
      itemCount: () => get().items.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: () => get().items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    }),
    {
      name: "netbazer-cart",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ items: state.items } as unknown as CartState),
    },
  ),
);
