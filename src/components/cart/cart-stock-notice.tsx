"use client";

import { AlertTriangle, X } from "lucide-react";
import { useCartStore } from "@/store/cart-store";

/** Tells the shopper what changed in their bag after a live stock check. */
export function CartStockNotice({ className = "" }: { className?: string }) {
  const notices = useCartStore((state) => state.stockNotices);
  const dismiss = useCartStore((state) => state.dismissStockNotices);
  if (notices.length === 0) return null;

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-[2px] border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 ${className}`}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        {notices.map((message) => (
          <p key={message}>{message}</p>
        ))}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss message"
        className="shrink-0 rounded p-0.5 hover:bg-amber-100 cursor-pointer"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export default CartStockNotice;
