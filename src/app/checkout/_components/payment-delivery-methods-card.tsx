"use client";

import { useId, type ReactNode } from "react";
import { AlertCircle, CreditCard, ShieldCheck, Truck } from "lucide-react";
import type {
  CheckoutPaymentMethod,
  SupportedOnlineChannel,
} from "../_types/checkout.types";
import { PaymentBrandMarks } from "./payment-brand-marks";

type PaymentDeliveryMethodsCardProps = {
  paymentMethod: CheckoutPaymentMethod;
  setPaymentMethod: (method: CheckoutPaymentMethod) => void;
  onlinePaymentAvailable?: boolean;
  /** True until the server has said whether online payment is available. */
  availabilityLoading?: boolean;
  supportedOnlineChannels?: SupportedOnlineChannel[];
};

type PaymentOptionCardProps = {
  checked: boolean;
  disabled?: boolean;
  value: CheckoutPaymentMethod;
  title: string;
  badge?: string;
  badgeTone?: "burgundy" | "muted" | "green";
  description: string;
  icon: ReactNode;
  channels?: SupportedOnlineChannel[];
  onSelect: () => void;
};

export function PaymentOptionCard({
  checked,
  disabled = false,
  value,
  title,
  badge,
  badgeTone = "burgundy",
  description,
  icon,
  channels = [],
  onSelect,
}: PaymentOptionCardProps) {
  const descriptionId = useId();
  const badgeClass =
    badgeTone === "muted"
      ? "border border-[#E2D3CB] bg-[#F3ECE7] text-[#5C4A47]"
      : badgeTone === "green"
        ? "border border-[#CDE6D6] bg-[#EEF7F1] text-[#166534]"
        : "bg-[#781426] text-[#FAF7F3]";
  return (
    <label
      className={`group relative block rounded-xl border p-4 transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#781426] has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-white sm:p-5 ${
        disabled
          ? "cursor-not-allowed border-dashed border-[#E2D3CB] bg-[#FAF7F3]"
          : checked
            ? "cursor-pointer border-[#781426] bg-[#F9EBEA] ring-1 ring-[#781426]/20"
            : "cursor-pointer border-[#E9DCD5] bg-white hover:border-[#C7B3A9] hover:bg-[#FAF7F3]/40"
      }`}
    >
      <input
        type="radio"
        name="checkout_payment_method"
        value={value}
        checked={checked}
        disabled={disabled}
        aria-describedby={descriptionId}
        onChange={onSelect}
        className="sr-only"
      />

      <div className="flex items-center gap-3.5">
        {/* Radio indicator */}
        <span
          aria-hidden="true"
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
            disabled
              ? "border-[#C9B9B2] bg-[#F3ECE7]"
              : checked
                ? "border-[#781426] bg-white"
                : "border-[#B9A79F] bg-white group-hover:border-[#781426]"
          }`}
        >
          {checked && !disabled && (
            <span className="h-2.5 w-2.5 rounded-full bg-[#781426]" />
          )}
        </span>

        {/* Option icon */}
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            checked && !disabled
              ? "border-[#E3C1C4] bg-white text-[#781426]"
              : "border-[#E9DCD5] bg-[#FAF7F3] text-[#5C4A47]"
          }`}
        >
          {icon}
        </span>

        {/* Details */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-sans text-sm font-semibold sm:text-[15px] ${
                disabled ? "text-[#5C4A47]" : "text-[#271719]"
              }`}
            >
              {title}
            </span>
            {badge && (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-wide ${badgeClass}`}
              >
                {badge}
              </span>
            )}
          </div>

          <p id={descriptionId} className="mt-1 text-xs leading-relaxed text-[#5C4A47] sm:text-[13px]">
            {description}
          </p>

          <PaymentBrandMarks channels={channels} />
        </div>
      </div>
    </label>
  );
}

export function PaymentDeliveryMethodsCard({
  paymentMethod,
  setPaymentMethod,
  onlinePaymentAvailable = true,
  availabilityLoading = false,
  supportedOnlineChannels = [],
}: PaymentDeliveryMethodsCardProps) {
  // Online payment is selectable only once the server has said it is available.
  const onlineSelectable = onlinePaymentAvailable && !availabilityLoading;
  const activeMethod: CheckoutPaymentMethod = onlineSelectable
    ? paymentMethod
    : "cod";
  const visibleChannels = onlinePaymentAvailable ? supportedOnlineChannels : [];
  const onlineDescription = availabilityLoading
    ? "Checking whether online payment is available…"
    : onlinePaymentAvailable
      ? "Pay by card or mobile banking. Your order is confirmed as soon as the payment is verified."
      : "Not available right now. Please choose Cash on Delivery.";

  return (
    <section
      aria-labelledby="payment-method-heading"
      className="rounded-2xl border border-[#E9DCD5] bg-white p-5 shadow-[0_2px_14px_-4px_rgba(39,23,25,0.05)] sm:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE5DF] pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F9EBEA] text-[#781426] ring-1 ring-[#EAD0CD]">
            <CreditCard className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="payment-method-heading"
              className="font-serif text-lg font-semibold tracking-tight text-[#271719] sm:text-xl"
            >
              Payment Method
            </h2>
            <p className="mt-0.5 text-xs text-[#77716E] sm:text-[13px]">
              Choose how you’d like to pay for your order
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FAF7F3] px-3 py-1 text-[11px] font-medium text-[#4B0B18]">
          <ShieldCheck
            className="h-3.5 w-3.5 text-[#1E7A46]"
            aria-hidden="true"
          />
          Protected Order
        </span>
      </div>

      <fieldset className="mt-5 min-w-0">
        <legend className="sr-only">Choose a payment method</legend>
        <div className="grid grid-cols-1 gap-3.5">
          <PaymentOptionCard
            value="cod"
            checked={activeMethod === "cod"}
            title="Cash on Delivery (COD)"
            badge="No extra charge"
            badgeTone="green"
            description="Pay in cash to the delivery agent when your order arrives."
            icon={<Truck className="h-4.5 w-4.5" aria-hidden="true" />}
            onSelect={() => setPaymentMethod("cod")}
          />

          <PaymentOptionCard
            value="sslcommerz"
            checked={activeMethod === "sslcommerz"}
            disabled={!onlineSelectable}
            title="Online Payment"
            badge={
              availabilityLoading
                ? undefined
                : onlinePaymentAvailable
                  ? "Secure payment"
                  : "Unavailable"
            }
            badgeTone={onlinePaymentAvailable ? "burgundy" : "muted"}
            description={onlineDescription}
            icon={<CreditCard className="h-4.5 w-4.5" aria-hidden="true" />}
            channels={visibleChannels}
            onSelect={() => {
              if (!onlineSelectable) return;
              setPaymentMethod("sslcommerz");
            }}
          />
        </div>
      </fieldset>

      {!availabilityLoading && !onlinePaymentAvailable && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#F2D3A4] bg-[#FEF8EC] px-3.5 py-3 text-xs font-medium text-[#6C4308]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-[#B47010]"
            aria-hidden="true"
          />
          <span>
            Online payment is temporarily unavailable. Please choose Cash on
            Delivery.
          </span>
        </div>
      )}
    </section>
  );
}
