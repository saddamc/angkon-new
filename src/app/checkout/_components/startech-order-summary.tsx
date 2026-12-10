"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
} from "lucide-react";
import type { CartItem } from "@/types/product";
import type { ShippingQuote } from "@/lib/shipping";
import type { AppliedPromo, CheckoutPaymentMethod } from "../_types/checkout.types";
import { getColorDisplayName } from "@/lib/storefront/color-swatches";
import { normalizeKnownCloudinaryProductUrl } from "@/lib/cloudinary/cloudinary-tawakkal-assets";

const FALLBACK_CART_IMAGE = "/placeholder.webp";

interface OrderSummaryProps {
  items: CartItem[];
  subtotal: number;
  shippingFee: number;
  shippingQuote: ShippingQuote | null;
  shippingLoading: boolean;
  isFreeDelivery: boolean;
  appliedPromo: AppliedPromo | null;
  discountAmount: number;
  finalTotal: number;
  /** Set on the payment step so the summary can show the payment charge and when payment happens. */
  paymentMethod?: CheckoutPaymentMethod;
  enablePromoCodes?: boolean;
  couponCode: string;
  setCouponCode: (value: string) => void;
  couponLoading: boolean;
  couponMessage: string | null;
  couponError: string | null;
  onApplyCoupon: (e: FormEvent) => void;
  onRemoveCoupon: () => void;
  onUpdateQuantity: (
    productId: number,
    size: string | undefined,
    quantity: number,
    color?: string,
  ) => void;
  onRemoveItem: (productId: number, size?: string, color?: string) => void;
}

function formatBdt(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-BD")}৳`;
}

export function OrderSummary({
  items,
  subtotal,
  shippingFee,
  shippingQuote,
  shippingLoading,
  isFreeDelivery,
  appliedPromo,
  discountAmount,
  finalTotal,
  paymentMethod,
  enablePromoCodes = true,
  couponCode,
  setCouponCode,
  couponLoading,
  couponMessage,
  couponError,
  onApplyCoupon,
  onRemoveCoupon,
  onUpdateQuantity,
  onRemoveItem,
}: OrderSummaryProps) {
  const [mobileExpanded, setMobileExpanded] = useState(true);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const effectiveFree = isFreeDelivery || shippingFee === 0;

  return (
    <aside
      aria-label="Order Summary"
      className="rounded-2xl border border-[#E9DCD5] bg-white p-5 shadow-[0_2px_14px_-4px_rgba(39,23,25,0.05)] lg:sticky lg:top-6"
    >
      {/* Header row with mobile expand/collapse toggle */}
      <div className="flex items-center justify-between gap-2 border-b border-[#EFE5DF] pb-3.5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E9DCD5] bg-[#FAF7F3] text-[#781426]"
          >
            <ShoppingBag className="h-4 w-4" />
          </span>
          <h2 className="font-serif text-base font-semibold tracking-tight text-[#271719] sm:text-lg">
            Order Summary
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-md border border-[#E7BB65]/55 bg-[#FAF3E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#6C4308]">
            {totalCount} {totalCount === 1 ? "Item" : "Items"}
          </span>

          <button
            type="button"
            onClick={() => setMobileExpanded((prev) => !prev)}
            aria-expanded={mobileExpanded}
            aria-label={
              mobileExpanded ? "Collapse order details" : "Expand order details"
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E9DCD5] bg-[#FAF7F3] text-[#4B0B18] transition hover:bg-[#F9EBEA] cursor-pointer lg:hidden"
          >
            {mobileExpanded ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible details on mobile, always expanded on lg+ */}
      <div className={`${mobileExpanded ? "block" : "hidden"} lg:block`}>
        {/* Line items */}
        <ul className="mt-4 max-h-72 space-y-3.5 overflow-y-auto pr-0.5">
          {items.map((item, idx) => {
            const lineTotal = item.price * item.quantity;
            const normalizedImage = item.image ? normalizeKnownCloudinaryProductUrl(item.image) : "";
            const thumbSrc =
              !normalizedImage || failedImages[normalizedImage]
                ? FALLBACK_CART_IMAGE
                : normalizedImage;
            const hasSize = Boolean(item.size && item.size !== "Default");
            const hasColor = Boolean(item.color);

            return (
              <li
                key={`${item.productId}-${item.size}-${item.color ?? "na"}-${idx}`}
                className="flex items-start gap-3 border-b border-[#F3EAE5] pb-3.5 last:border-b-0 last:pb-0"
              >
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-[#E9DCD5] bg-[#FAF7F3]">
                  <Image
                    src={thumbSrc}
                    alt={item.name}
                    fill
                    sizes="56px"
                    className="object-cover"
                    onError={() => {
                      if (normalizedImage && !failedImages[normalizedImage]) {
                        setFailedImages((prev) => ({ ...prev, [normalizedImage]: true }));
                      }
                    }}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13px] font-medium leading-snug text-[#271719]">
                      {item.name}
                    </p>
                    <span className="shrink-0 text-[13px] font-semibold text-[#271719]">
                      {formatBdt(lineTotal)}
                    </span>
                  </div>

                  {(hasSize || hasColor) && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {hasColor && item.color && (
                        <span className="inline-flex items-center rounded bg-[#F9EBEA] px-1.5 py-0.5 text-[10px] font-medium text-[#4B0B18]">
                          Color: {getColorDisplayName(item.color)}
                        </span>
                      )}
                      {hasSize && (
                        <span className="inline-flex items-center rounded bg-[#FAF7F3] px-1.5 py-0.5 text-[10px] font-medium text-[#5C4A47] ring-1 ring-[#E9DCD5]">
                          Size: {item.size}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-lg border border-[#E9DCD5] bg-[#FCFBF9]">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${item.name}`}
                        disabled={item.quantity <= 1}
                        onClick={() =>
                          onUpdateQuantity(
                            item.productId,
                            item.size,
                            Math.max(1, item.quantity - 1),
                            item.color,
                          )
                        }
                        className="flex h-6 w-6 items-center justify-center text-[#4B0B18] transition hover:bg-[#F9EBEA] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-semibold text-[#271719]">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${item.name}`}
                        onClick={() =>
                          onUpdateQuantity(
                            item.productId,
                            item.size,
                            item.quantity + 1,
                            item.color,
                          )
                        }
                        disabled={item.quantity >= (item.maxQuantity ?? 99)}
                        title={
                          item.quantity >= (item.maxQuantity ?? 99)
                            ? `Only ${item.maxQuantity ?? 99} available in stock`
                            : undefined
                        }
                        className="flex h-6 w-6 items-center justify-center text-[#4B0B18] transition hover:bg-[#F9EBEA] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() =>
                        onRemoveItem(item.productId, item.size, item.color)
                      }
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#77716E] transition hover:bg-[#F9EBEA] hover:text-[#781426] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {/* Promo / Coupon code */}
        {enablePromoCodes && (
          <div className="mt-4 border-t border-dashed border-[#E9DCD5] pt-3.5">
            {appliedPromo ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C6DFCB] bg-[#F2FBF4] px-3 py-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Tag
                    className="h-3.5 w-3.5 shrink-0 text-[#166534]"
                    aria-hidden="true"
                  />
                  <span className="truncate font-semibold text-[#166534]">
                    {appliedPromo.code} applied
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onRemoveCoupon}
                  className="shrink-0 font-semibold text-[#781426] underline-offset-2 hover:underline cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onApplyCoupon(e);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="Promo / Coupon code"
                  aria-label="Promo or coupon code"
                  disabled={couponLoading}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-[#E9DCD5] bg-[#FCFBF9] px-3 text-xs font-medium uppercase tracking-wide text-[#271719] outline-none placeholder:normal-case placeholder:tracking-normal placeholder:text-[#77716E]/70 focus:border-[#781426] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={couponLoading || !couponCode.trim()}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[#E9DCD5] bg-[#FAF7F3] px-3.5 text-xs font-semibold text-[#4B0B18] transition hover:border-[#781426]/40 hover:bg-[#F9EBEA] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  {couponLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    "Apply"
                  )}
                </button>
              </form>
            )}

            {couponMessage && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#166534]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{couponMessage}</span>
              </p>
            )}
            {couponError && (
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#991B1B]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{couponError}</span>
              </p>
            )}
          </div>
        )}

        {/* Cost breakdown */}
        <div className="mt-4 space-y-2 border-t border-[#EFE5DF] pt-3.5 text-xs sm:text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#77716E]">Sub-Total:</span>
            <span className="font-semibold text-[#271719]">
              {formatBdt(subtotal)}
            </span>
          </div>

          <div className="flex items-start justify-between gap-3">
            <span className="text-[#77716E]">Home Delivery:</span>
            <div className="text-right">
              {shippingLoading && !shippingQuote ? (
                <span className="inline-block h-4 w-14 animate-pulse rounded bg-[#EFE5DF]" />
              ) : shippingQuote && !shippingQuote.zoneKnown ? (
                <span className="text-xs font-medium text-[#77716E]">
                  Select district
                </span>
              ) : effectiveFree ? (
                <span className="font-semibold text-[#166534]">
                  Free
                </span>
              ) : (
                <span className="font-semibold text-[#271719]">
                  {formatBdt(shippingFee)}
                </span>
              )}

              {shippingQuote?.amountToFreeDelivery !== null &&
                shippingQuote &&
                shippingQuote.amountToFreeDelivery > 0 && (
                  <p className="mt-0.5 text-[11px] font-medium text-[#8C6214]">
                    Add {formatBdt(shippingQuote.amountToFreeDelivery)} more for
                    free delivery
                  </p>
                )}
            </div>
          </div>

          {discountAmount > 0 && (
            <div className="flex items-center justify-between gap-3 text-[#166534]">
              <span>Coupon Discount:</span>
              <span className="font-semibold">
                -{formatBdt(discountAmount)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Highlighted Burgundy Total Banner (always visible even when mobile summary collapsed) */}
      <div className="mt-4 flex items-center justify-between rounded-xl bg-[#4B0B18] px-4 py-3 text-white shadow-xs">
        <span className="font-serif text-sm font-bold tracking-tight sm:text-base">
          Total:
        </span>
        <span className="font-serif text-lg font-bold tracking-tight text-[#E7BB65] sm:text-xl">
          {formatBdt(finalTotal)}
        </span>
      </div>

      {paymentMethod && (
        <p className="mt-2.5 px-1 text-[11px] leading-relaxed text-[#5C4A47] sm:text-xs" aria-live="polite">
          {paymentMethod === "cod"
            ? `Pay ${formatBdt(finalTotal)} in cash to the delivery agent when your order arrives.`
            : `You will pay ${formatBdt(finalTotal)} on the secure payment page. Your order is confirmed only after we verify the payment.`}
        </p>
      )}
    </aside>
  );
}

export const StarTechOrderSummary = OrderSummary;
