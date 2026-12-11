"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
} from "lucide-react";
import type { CartItem } from "@/types/product";
import type { ShippingQuote } from "@/lib/shipping";
import type {
  AppliedPromo,
  CheckoutPaymentMethod,
} from "../_types/checkout.types";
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
  /** Rendered directly under the total (used for the Confirm Order button). */
  footer?: ReactNode;
}

function formatBdt(amount: number): string {
  return `৳${Math.round(amount).toLocaleString("en-BD")}`;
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
  footer,
}: OrderSummaryProps) {
  // Collapsed by default on phones so the checkout step stays first; always open on desktop.
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const mobileDetails = `${mobileExpanded ? "block" : "hidden"} lg:block`;
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const effectiveFree = isFreeDelivery || shippingFee === 0;
  const freeThreshold = shippingQuote?.freeDeliveryThreshold ?? 0;
  const freeProgressPct =
    freeThreshold > 0
      ? Math.min(100, Math.max(4, Math.round((subtotal / freeThreshold) * 100)))
      : 0;

  return (
    <aside
      aria-label="Order Summary"
      className="rounded-xl border border-[#E6D9D2] bg-white p-5 shadow-[0_1px_4px_rgba(39,23,25,0.04)] lg:sticky lg:top-6"
    >
      {/* Header row with mobile expand/collapse toggle */}
      <div className="flex items-center justify-between gap-2 border-b border-[#EFE5DF] pb-3.5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#EAD0CD] bg-[#F9EBEA] text-[#781426]"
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
            const normalizedImage = item.image
              ? normalizeKnownCloudinaryProductUrl(item.image)
              : "";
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
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E9DCD5] bg-[#FAF7F3]">
                  <Image
                    src={thumbSrc}
                    alt={item.name}
                    fill
                    sizes="64px"
                    className="object-cover"
                    onError={() => {
                      if (normalizedImage && !failedImages[normalizedImage]) {
                        setFailedImages((prev) => ({
                          ...prev,
                          [normalizedImage]: true,
                        }));
                      }
                    }}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13.5px] font-semibold leading-snug text-[#271719]">
                      {item.name}
                    </p>
                    <span className="shrink-0 font-sans text-[14px] font-bold tabular-nums text-[#271719]">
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
                    <div className="inline-flex items-center rounded-md border border-[#E9DCD5] bg-[#FCFBF9]">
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
          <div className="mt-4 border-t border-dashed border-[#E9DCD5] pt-4">
            {appliedPromo ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#C6DFCB] bg-[#F2FBF4] px-3 py-2 text-xs">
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
                <div className="relative min-w-0 flex-1">
                  <Tag
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#781426]/75"
                  />
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="Promo / Coupon code"
                    aria-label="Promo or coupon code"
                    disabled={couponLoading}
                    className="h-10 w-full rounded-lg border border-[#DFCFC7] bg-white pl-8 pr-3 text-[13px] font-semibold uppercase tracking-wide text-[#271719] outline-none transition placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-[#9A8D88] hover:border-[#C5AFA5] focus:border-[#781426] focus:ring-[3px] focus:ring-[#781426]/12"
                  />
                </div>
                <button
                  type="submit"
                  disabled={couponLoading || !couponCode.trim()}
                  className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-[#E8CDD0] bg-[#FAF0F1] px-4 text-[13px] font-semibold text-[#781426] transition hover:border-[#781426] hover:bg-[#781426] hover:text-white disabled:cursor-not-allowed disabled:border-[#EFE2E3] disabled:bg-[#FAF4F4] disabled:text-[#781426]/45 cursor-pointer"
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
        <div className="mt-4 space-y-2.5 border-t border-[#EFE5DF] pt-4 text-[13.5px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#5C4A47]">Sub-Total</span>
            <span className="font-sans font-semibold tabular-nums text-[#271719]">
              {formatBdt(subtotal)}
            </span>
          </div>

          {discountAmount > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#5C4A47]">Discount</span>
              <span className="font-sans font-semibold tabular-nums text-[#166534]">
                −{formatBdt(discountAmount)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#5C4A47]">
              <span>Home Delivery:</span>
              <span
                title="Delivery rate is based on your district (Dhaka, Near Dhaka, or Outside Dhaka)."
                className="inline-flex text-[#9B8B86]"
              >
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </span>
            <div className="text-right">
              {shippingLoading && !shippingQuote ? (
                <span className="inline-block h-4 w-14 animate-pulse rounded bg-[#EFE5DF]" />
              ) : shippingQuote && !shippingQuote.zoneKnown ? (
                <span className="text-[12.5px] font-medium text-[#77716E]">
                  Select district
                </span>
              ) : effectiveFree ? (
                <span className="font-semibold text-[#166534]">Free</span>
              ) : (
                <span className="font-sans font-semibold tabular-nums text-[#271719]">
                  {formatBdt(shippingFee)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Highlighted Total Payable Banner (always visible even when mobile summary collapsed) */}
      <div className="mt-4 flex items-center justify-between rounded-lg border border-[#EFE2D5] bg-[#FAF4EE] px-4 py-3.5">
        <span className="font-heading text-[15px] font-bold tracking-tight text-[#271719] sm:text-base">
          Total Payable
        </span>
        <span className="font-sans text-[21px] font-extrabold tabular-nums tracking-tight text-[#781426] sm:text-[23px]">
          {formatBdt(finalTotal)}
        </span>
      </div>

      <div className={mobileDetails}>
        {/* Free Delivery Progress Bar */}
        {shippingQuote?.amountToFreeDelivery !== null &&
          shippingQuote &&
          shippingQuote.amountToFreeDelivery > 0 && (
            <div className="mt-3 rounded-lg border border-[#D4E6D9] bg-[#F3FAF5] px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[#166534]">
                <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Add {formatBdt(shippingQuote.amountToFreeDelivery)} more for
                  free delivery
                </span>
              </div>
              {freeThreshold > 0 && (
                <div
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#DCEBDD]"
                >
                  <div
                    className="h-full rounded-full bg-[#16A34A] transition-all duration-300"
                    style={{ width: `${freeProgressPct}%` }}
                  />
                </div>
              )}
            </div>
          )}

        {shippingQuote?.freeByThreshold && (
          <div className="mt-3 rounded-lg border border-[#D4E6D9] bg-[#F3FAF5] px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-[#166534]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Free delivery unlocked on your order</span>
            </div>
            <div
              aria-hidden="true"
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#16A34A]"
            />
          </div>
        )}

        {paymentMethod && (
          <p
            className="mt-3 px-0.5 text-[12px] leading-relaxed text-[#5C4A47]"
            aria-live="polite"
          >
            {paymentMethod === "cod"
              ? `Pay ${formatBdt(finalTotal)} in cash to the delivery agent when your order arrives.`
              : `You will pay ${formatBdt(finalTotal)} on the secure payment page. Your order is confirmed only after we verify the payment.`}
          </p>
        )}
      </div>

      {/* Desktop only: on phones the step's own button sits under the form. */}
      {footer && <div className="mt-3.5 hidden lg:block">{footer}</div>}
    </aside>
  );
}

export const StarTechOrderSummary = OrderSummary;
