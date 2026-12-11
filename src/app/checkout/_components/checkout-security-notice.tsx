"use client";

import { Headphones, Lock, ShieldCheck, Truck } from "lucide-react";

/**
 * Step 2 soft-rose payment security assurance card ("Your Payment is Safe").
 */
export function CheckoutSecurityNotice({
  onlinePaymentAvailable = false,
}: {
  onlinePaymentAvailable?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-[#F0D6D3] bg-[#FDF7F7] px-4 py-3.5 sm:px-5 sm:py-4">
      <div className="flex items-start gap-3.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5C5C1] bg-white text-[#781426]">
          <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 className="font-serif text-sm font-semibold tracking-tight text-[#4B0B18]">
            Your Payment is Safe
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[#5C4A47]">
            We use industry-standard encryption to keep your transaction secure
            {onlinePaymentAvailable ? " and protected with SSLCOMMERZ." : " and protected."}
          </p>
        </div>
      </div>

      {onlinePaymentAvailable ? (
        <span className="hidden shrink-0 rounded bg-[#1B64A4] px-2 py-0.5 text-[10px] font-extrabold tracking-tight text-white sm:inline-flex">
          SSLCommerz
        </span>
      ) : (
        <span className="hidden shrink-0 rounded border border-[#E5C5C1] bg-white px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#781426] sm:inline-flex">
          256-Bit SSL
        </span>
      )}
    </div>
  );
}

/**
 * Minimal, quiet editorial trust bar displayed beneath the checkout steps.
 * Explicitly surfaces Cash on Delivery availability across both steps.
 */
export function CheckoutTrustStrip() {
  const items = [
    {
      icon: Lock,
      title: "Encrypted Checkout",
      detail: "Protected end-to-end order submission",
    },
    {
      icon: Truck,
      title: "Cash on Delivery Available",
      detail: "Clear delivery rates by district before confirmation",
    },
    {
      icon: Headphones,
      title: "Dedicated Atelier Support",
      detail: "Verified order confirmation & invoice tracking",
    },
  ] as const;

  return (
    <section
      aria-label="Checkout assurances"
      className="mt-8 border-t border-[#E9DCD5] pt-5"
    >
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[#E9DCD5]">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.title} className="flex items-start gap-3 sm:px-5 sm:first:pl-0 sm:last:pr-0">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#781426]" strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold leading-tight text-[#271719]">{item.title}</p>
                <p className="mt-1 text-[12px] leading-snug text-[#6B5F5C]">{item.detail}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
