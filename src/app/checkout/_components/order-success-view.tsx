import Link from "next/link";
import { CheckCircle, ShoppingBag, Sparkles } from "lucide-react";
import { getPaymentMethodLabel } from "@/lib/payment-methods";
import { CheckoutHeader } from "./checkout-header";
import type {
  AccountInfo,
  CheckoutPaymentMethod,
  ConfirmedCustomer,
} from "../_types/checkout.types";

interface OrderSuccessViewProps {
  orderId: string | number | null;
  paymentMethod: CheckoutPaymentMethod;
  confirmedSubtotal: number | null;
  confirmedShippingFee: number | null;
  confirmedDiscount: number | null;
  confirmedPromoCode: string | null;
  confirmedTotal: number | null;
  confirmedCustomer: ConfirmedCustomer | null;
  accountInfo: AccountInfo | null;
  isEmailVerified: boolean;
  isGuestOrder: boolean;
  guestEmail: string;
}

function formatBdt(amount: number): string {
  return `৳${Math.round(amount).toLocaleString("en-BD")}`;
}

export function OrderSuccessView({
  orderId,
  paymentMethod,
  confirmedSubtotal,
  confirmedShippingFee,
  confirmedDiscount,
  confirmedPromoCode,
  confirmedTotal,
  confirmedCustomer,
  accountInfo,
  isEmailVerified,
  isGuestOrder,
  guestEmail,
}: OrderSuccessViewProps) {
  return (
    <div className="min-h-screen bg-[#FAF7F3] text-[#271719]">
      <CheckoutHeader />

      <main className="mx-auto max-w-xl px-4 py-10 text-center sm:px-6 sm:py-14 lg:px-8">
        {/* Success Icon */}
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full border border-[#C6DFCB] bg-[#F2FBF4] text-[#1E7A46] shadow-xs">
          <CheckCircle className="h-10 w-10 text-[#1E7A46]" aria-hidden="true" />
        </div>

        <h1 className="font-serif text-3xl font-bold tracking-tight text-[#271719] sm:text-4xl">
          Order Confirmed!
        </h1>
        <p className="mt-2 text-sm text-[#5C4A47] sm:text-base">
          Thank you for shopping with{" "}
          <strong className="font-serif tracking-wider text-[#4B0B18]">ANGKON</strong>.{" "}
          {orderId && (
            <span className="font-semibold text-[#271719]">Order #{orderId}</span>
          )}{" "}
          has been placed.
        </p>

        {(accountInfo?.emailVerified || isEmailVerified) && (
          <p className="mt-2.5 inline-flex items-center justify-center gap-1.5 rounded-full border border-[#C6DFCB] bg-[#F2FBF4] px-3 py-1 text-xs font-semibold text-[#166534]">
            <CheckCircle className="h-3.5 w-3.5 text-[#1E7A46]" aria-hidden="true" />
            Email verified
          </p>
        )}

        {/* Confirmed Details Card */}
        <div className="mt-6 w-full space-y-3.5 rounded-2xl border border-[#E9DCD5] bg-white p-5 text-left text-sm shadow-[0_2px_16px_-4px_rgba(39,23,25,0.06)] sm:p-7">
          <div className="flex items-center justify-between border-b border-[#EFE5DF] pb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#77716E]">
              Payment method
            </span>
            <strong className="text-xs font-semibold text-[#271719] sm:text-sm">
              {getPaymentMethodLabel(paymentMethod)}
            </strong>
          </div>

          {confirmedSubtotal !== null && (
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="text-[#77716E]">Items Subtotal:</span>
              <span className="font-semibold text-[#271719]">
                {formatBdt(confirmedSubtotal)}
              </span>
            </div>
          )}

          {confirmedShippingFee !== null && (
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="text-[#77716E]">Delivery fee:</span>
              <strong
                className={
                  confirmedShippingFee === 0
                    ? "font-semibold text-[#166534]"
                    : "font-semibold text-[#271719]"
                }
              >
                {confirmedShippingFee === 0 ? "0৳ (Free)" : formatBdt(confirmedShippingFee)}
              </strong>
            </div>
          )}

          {confirmedDiscount !== null && confirmedDiscount > 0 && (
            <div className="flex items-center justify-between text-xs text-[#166534] sm:text-sm">
              <span>Promo Discount ({confirmedPromoCode || "Applied"}):</span>
              <strong className="font-semibold">
                -{formatBdt(confirmedDiscount)}
              </strong>
            </div>
          )}

          {confirmedTotal !== null && (
            <div className="flex items-center justify-between rounded-xl border border-[#EFE2D5] bg-[#FAF4EE] px-4 py-3.5">
              <span className="font-heading text-base font-bold text-[#271719]">Total Amount</span>
              <span className="font-sans text-xl font-extrabold tabular-nums text-[#781426]">
                {formatBdt(confirmedTotal)}
              </span>
            </div>
          )}

          {confirmedCustomer && (
            <div className="space-y-1 border-t border-[#EFE5DF] pt-3 text-xs text-[#5C4A47]">
              <p>
                <strong className="text-[#271719]">Delivery to:</strong>{" "}
                {confirmedCustomer.name} (
                <span className="font-semibold text-[#781426]">
                  {confirmedCustomer.phone}
                </span>
                )
              </p>
              <p className="text-[#77716E]">{confirmedCustomer.address}</p>
            </div>
          )}

          <p className="border-t border-[#EFE5DF] pt-3 text-[11px] text-[#77716E]">
            Our support team will contact you to confirm delivery dispatch.
          </p>
        </div>

        {/* Guest order: the account is reached only by proving the email (audit H-2) */}
        {isGuestOrder && (
          <div className="mt-5 rounded-2xl border border-[#E9DCD5] bg-white p-5 text-left shadow-xs sm:p-6">
            <div className="mb-2 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#781426]" aria-hidden="true" />
              <h3 className="font-serif text-sm font-semibold text-[#271719]">
                Track this order in My Account
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[#77716E]">
              {accountInfo?.status === "created" ? (
                <>
                  We&apos;ve sent a verification link to{" "}
                  <strong className="text-[#271719]">{guestEmail}</strong>. Open it, or sign in
                  with a one-time code sent to that email, to see this order and save your
                  details for next time.
                </>
              ) : (
                <>
                  Sign in with a one-time code sent to{" "}
                  <strong className="text-[#271719]">{guestEmail}</strong> to see this order and
                  save your details for next time.
                </>
              )}
            </p>
            <Link
              href="/my-account"
              className="mt-3.5 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#781426] px-5 text-xs font-semibold text-white transition hover:bg-[#4B0B18]"
            >
              Sign in with a code
            </Link>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/products"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#781426] px-8 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#4B0B18]"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            Continue Shopping
          </Link>
          <Link
            href="/my-account"
            className="inline-flex items-center justify-center gap-2 rounded-full border border-[#E9DCD5] bg-white px-8 py-3 text-sm font-semibold text-[#271719] transition hover:border-[#781426]/40 hover:bg-[#F9EBEA]"
          >
            View My Account
          </Link>
        </div>
      </main>
    </div>
  );
}
