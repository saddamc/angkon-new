import Link from "next/link";
import { CheckCircle, Eye, EyeOff, Loader2, ShoppingBag, Sparkles } from "lucide-react";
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
  postOrderPassword: string;
  setPostOrderPassword: (val: string) => void;
  showPostPassword: boolean;
  setShowPostPassword: (show: boolean) => void;
  savingPostAccount: boolean;
  postAccountSuccess: boolean;
  postAccountError: string | null;
  onSavePostAccountPassword: (e: React.FormEvent) => void;
}

function formatBdt(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-BD")}৳`;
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
  postOrderPassword,
  setPostOrderPassword,
  showPostPassword,
  setShowPostPassword,
  savingPostAccount,
  postAccountSuccess,
  postAccountError,
  onSavePostAccountPassword,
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
            <div className="flex items-center justify-between rounded-xl bg-[#4B0B18] px-4 py-3 text-white">
              <span className="font-serif text-base font-bold">Total Amount:</span>
              <span className="font-serif text-xl font-bold text-[#E7BB65]">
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

        {/* Post-Order Guest Account Creation Card */}
        {isGuestOrder && (
          <div className="mt-5 rounded-2xl border border-[#E9DCD5] bg-white p-5 text-left shadow-xs sm:p-6">
            <div className="mb-2 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#781426]" aria-hidden="true" />
              <h3 className="font-serif text-sm font-semibold text-[#271719]">
                Save your details for future orders
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[#77716E]">
              Create a password for{" "}
              <strong className="text-[#271719]">{guestEmail}</strong> to easily track
              this order and speed up future checkouts.
            </p>

            {postAccountSuccess ? (
              <div className="mt-3.5 flex items-center gap-2 rounded-xl border border-[#C6DFCB] bg-[#F2FBF4] p-3 text-xs font-semibold text-[#166534]">
                <CheckCircle className="h-4 w-4 shrink-0 text-[#1E7A46]" />
                <span>
                  Account secured! You are now logged in and can view all orders in My
                  Account.
                </span>
              </div>
            ) : (
              <form onSubmit={onSavePostAccountPassword} className="mt-3.5 space-y-2.5">
                <div className="relative">
                  <input
                    type={showPostPassword ? "text" : "password"}
                    value={postOrderPassword}
                    onChange={(e) => setPostOrderPassword(e.target.value)}
                    placeholder="Create a password (min. 6 characters)"
                    className="h-10 w-full rounded-xl border border-[#E9DCD5] bg-[#FCFBF9] pl-3.5 pr-10 text-xs text-[#271719] outline-none placeholder:text-[#77716E]/60 focus:border-[#781426] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPostPassword(!showPostPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#77716E] hover:text-[#271719] cursor-pointer"
                  >
                    {showPostPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {postAccountError && (
                  <p className="text-xs font-medium text-red-700">{postAccountError}</p>
                )}

                <button
                  type="submit"
                  disabled={savingPostAccount || !postOrderPassword}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#781426] px-5 text-xs font-semibold text-white transition hover:bg-[#4B0B18] disabled:opacity-50 cursor-pointer"
                >
                  {savingPostAccount ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    "Save Password & Create Account"
                  )}
                </button>
              </form>
            )}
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
