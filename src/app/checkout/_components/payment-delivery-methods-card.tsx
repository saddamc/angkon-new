import type { ReactNode } from "react";
import { Check, CreditCard, ShieldCheck, Truck } from "lucide-react";
import type { CheckoutPaymentMethod } from "../_types/checkout.types";
import { isOnlinePaymentMethod } from "@/lib/payment-methods";

interface PaymentDeliveryMethodsCardProps {
  paymentMethod: CheckoutPaymentMethod;
  setPaymentMethod: (method: CheckoutPaymentMethod) => void;
  onlinePaymentAvailable?: boolean;
}

interface PaymentOptionCardProps {
  value: "cod" | "sslcommerz";
  title: string;
  subtitle: string;
  description: string;
  footnote?: string;
  icon: ReactNode;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

function PaymentOptionCard({
  value,
  title,
  subtitle,
  description,
  footnote,
  icon,
  selected,
  disabled = false,
  onSelect,
}: PaymentOptionCardProps) {
  return (
    <label
      className={`group relative flex h-full flex-col justify-between rounded-xl border p-4 transition-all duration-200 focus-within:ring-2 focus-within:ring-[#E1B76F]/70 ${
        disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer"
      } ${
        selected
          ? "border-[#E1B76F] bg-gradient-to-b from-[#2c050a] to-[#1e0305] shadow-[0_0_0_1px_rgba(225,183,111,0.35),0_10px_24px_-14px_rgba(225,183,111,0.45)]"
          : "border-[#E1B76F]/20 bg-[#250407]/75 hover:border-[#E1B76F]/45 hover:bg-[#2a0508]"
      }`}
    >
      <input
        type="radio"
        name="checkout_payment_method"
        value={value}
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
        className="sr-only"
      />

      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                selected
                  ? "border-[#E1B76F]/50 bg-[#530911] text-[#E1B76F]"
                  : "border-[#E1B76F]/20 bg-[#3a070d] text-[#E1B76F]/80 group-hover:border-[#E1B76F]/35"
              }`}
            >
              {icon}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight text-white">{title}</div>
              <div className="mt-0.5 text-[11px] font-medium tracking-wide text-[#E1B76F]/85">
                {subtitle}
              </div>
            </div>
          </div>

          <span
            aria-hidden="true"
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all ${
              selected
                ? "border-[#E1B76F] bg-[#E1B76F] text-[#220406]"
                : "border-[#E1B76F]/35 bg-[#1b0305] group-hover:border-[#E1B76F]/60"
            }`}
          >
            {selected && <Check className="h-3 w-3 stroke-[3]" />}
          </span>
        </div>

        <p className="mt-3 border-t border-[#E1B76F]/10 pt-3 text-xs leading-relaxed text-stone-200/90">
          {description}
        </p>
      </div>

      {footnote && (
        <p className="mt-2 text-[11px] leading-relaxed text-stone-400">{footnote}</p>
      )}
    </label>
  );
}

/**
 * Keep the store checkout choice simple: COD or pay online.
 * SSLCOMMERZ owns the individual bKash/Nagad/card/banking choices on its
 * hosted page, so they should not appear here as duplicate payment methods.
 */
export function PaymentDeliveryMethodsCard({
  paymentMethod,
  setPaymentMethod,
  onlinePaymentAvailable = true,
}: PaymentDeliveryMethodsCardProps) {
  const onlineSelected = isOnlinePaymentMethod(paymentMethod);

  return (
    <section className="rounded-2xl border border-[#E1B76F]/25 bg-[#3b050b] p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#E1B76F]/20 pb-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E1B76F]/30 bg-[#530911] text-[#E1B76F]">
            <CreditCard aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h3 className="font-serif text-base font-bold tracking-wide text-white">
              Payment method
            </h3>
            <p className="text-xs text-stone-300/80">Choose how you&apos;d like to pay</p>
          </div>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full border border-[#E1B76F]/20 bg-[#250407]/80 px-3 py-1 text-[11px] font-medium text-[#E1B76F] sm:inline-flex">
          <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-emerald-400" />
          Secure checkout
        </span>
      </div>

      <fieldset>
        <legend className="sr-only">Select a payment method</legend>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <PaymentOptionCard
            value="cod"
            title="Cash on Delivery"
            subtitle="Pay at delivery"
            description="Pay the delivery agent when your order arrives."
            icon={<Truck aria-hidden="true" className="h-4 w-4" />}
            selected={paymentMethod === "cod"}
            onSelect={() => setPaymentMethod("cod")}
          />

          <PaymentOptionCard
            value="sslcommerz"
            title="Online payment"
            subtitle="SSLCOMMERZ"
            description="Pay securely now using the methods available on the gateway page."
            footnote="Available methods may include mobile wallets, cards, and supported mobile or internet banking."
            icon={<CreditCard aria-hidden="true" className="h-4 w-4" />}
            selected={onlineSelected}
            disabled={!onlinePaymentAvailable}
            onSelect={() => {
              if (onlinePaymentAvailable) setPaymentMethod("sslcommerz");
            }}
          />
        </div>
      </fieldset>

      {onlinePaymentAvailable ? (
        <p className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#E1B76F]/15 bg-[#250407]/65 px-3.5 py-2.5 text-[11px] leading-relaxed text-stone-300">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            When you continue, you&apos;ll be redirected to SSLCOMMERZ to choose an available
            payment method and complete payment securely.
          </span>
        </p>
      ) : (
        <p
          role="status"
          className="mt-4 rounded-xl border border-amber-400/25 bg-amber-950/30 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200"
        >
          Online payment is temporarily unavailable. Please choose Cash on Delivery.
        </p>
      )}
    </section>
  );
}
