"use client";

import { useId, type ReactNode } from "react";
import { AlertCircle, CreditCard, ShieldCheck, Truck } from "lucide-react";
import type {
  CheckoutPaymentMethod,
  SupportedOnlineChannel,
} from "../_types/checkout.types";

type PaymentDeliveryMethodsCardProps = {
  paymentMethod: CheckoutPaymentMethod;
  setPaymentMethod: (method: CheckoutPaymentMethod) => void;
  onlinePaymentAvailable?: boolean;
  /** True until the server has said whether online payment is available. */
  availabilityLoading?: boolean;
  supportedOnlineChannels?: SupportedOnlineChannel[];
};

const CHANNEL_BADGES: Record<
  SupportedOnlineChannel,
  { label: string; bg: string; text: string; border: string }
> = {
  visa: {
    label: "VISA",
    bg: "bg-[#F4F6FA]",
    text: "text-[#1A1F71]",
    border: "border-[#D9E0EC]",
  },
  mastercard: {
    label: "Mastercard",
    bg: "bg-[#FDF6F2]",
    text: "text-[#B32818]",
    border: "border-[#F0D6CC]",
  },
  bkash: {
    label: "bKash",
    bg: "bg-[#FDF2F7]",
    text: "text-[#C2185B]",
    border: "border-[#F3CFE0]",
  },
  nagad: {
    label: "Nagad",
    bg: "bg-[#FEF6F0]",
    text: "text-[#D84315]",
    border: "border-[#F6D8C7]",
  },
  rocket: {
    label: "Rocket",
    bg: "bg-[#F8F3FC]",
    text: "text-[#6A1B9A]",
    border: "border-[#E3D0F0]",
  },
  upay: {
    label: "Upay",
    bg: "bg-[#F3F8FE]",
    text: "text-[#1565C0]",
    border: "border-[#CFE0F5]",
  },
  amex: {
    label: "AMEX",
    bg: "bg-[#F2F7FB]",
    text: "text-[#006FCF]",
    border: "border-[#CCE0F2]",
  },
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

      <div className="flex items-start gap-3.5">
        {/* Radio indicator */}
        <span
          aria-hidden="true"
          className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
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
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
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

          {channels.length > 0 && (
            <div
              className="mt-3 flex flex-wrap items-center gap-1.5"
              aria-label="Supported payment methods"
            >
              {channels.map((channel) => {
                const badgeConfig = CHANNEL_BADGES[channel];
                return (
                  <span
                    key={channel}
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-tight ${badgeConfig.bg} ${badgeConfig.text} ${badgeConfig.border}`}
                  >
                    {badgeConfig.label}
                  </span>
                );
              })}
            </div>
          )}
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
      ? "Pay securely using supported cards, mobile banking and wallets. Your order is confirmed once the payment is verified."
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
              Choose a secure and convenient way to pay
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
            description="Pay the delivery agent in cash when your order arrives."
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
