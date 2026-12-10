import { CheckCircle2, XCircle } from "lucide-react";
import type { StockInfo } from "@/lib/storefront/stock";

interface StockBadgeProps {
  stock: StockInfo;
  /** "md" for the product page and quick view, "sm" for product cards */
  size?: "md" | "sm";
  /** Replaces the text (for example a warning) while keeping the colours. */
  textOverride?: string;
  className?: string;
}

/**
 * Stock status badge. Solid fills with white text stay readable on the maroon
 * storefront (white on red-600 = 4.8:1, on emerald-700 = 5.5:1). The icon makes
 * the status clear without relying on colour alone.
 */
export function StockBadge({ stock, size = "md", textOverride, className = "" }: StockBadgeProps) {
  const tone = stock.inStock
    ? "bg-emerald-700 border-emerald-300/60"
    : "bg-red-600 border-red-200/70";
  const Icon = stock.inStock ? CheckCircle2 : XCircle;
  const hasCount = stock.inStock && stock.detail !== stock.label;
  const count = hasCount ? stock.detail.slice(stock.label.length).replace(/[()]/g, "").trim() : "";

  if (size === "sm") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold leading-none text-white shadow-sm ${tone} ${className}`}
      >
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        {textOverride ?? stock.label}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 leading-none text-white shadow-md ${tone} ${className}`}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
      <span className="text-[15px] font-extrabold tracking-wide">
        {textOverride ?? stock.label}
      </span>
      {count && (
        <>
          <span className="h-4 w-px bg-white/40" aria-hidden="true" />
          <span className="text-[13px] font-medium text-white/95">{count}</span>
        </>
      )}
    </span>
  );
}
