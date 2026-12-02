"use client";

import { Headphones, Lock, ShieldCheck, Truck } from "lucide-react";

/**
 * Step 2 soft-rose payment security assurance card ("Your Payment is Safe").
 */
export function CheckoutSecurityNotice() {
  return (
    <div className="flex items-start gap-3.5 rounded-xl border border-[#F0D6D3] bg-[#F9EBEA] px-4 py-3.5 sm:px-5 sm:py-4">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E5C5C1] bg-white text-[#781426]">
        <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <h3 className="font-serif text-sm font-semibold tracking-tight text-[#4B0B18]">
          Your Payment is Safe
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-[#5C4A47]">
          We use industry-standard encryption to keep your transaction secure
          and protected.
        </p>
      </div>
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
      title: "Cash on Delivery available nationwide",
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
      className="mt-8 rounded-2xl border border-[#E9DCD5] bg-white px-4 py-4 shadow-[0_2px_12px_-4px_rgba(39,23,25,0.04)] sm:px-6"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-6">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FAF7F3] text-[#781426] ring-1 ring-[#E9DCD5]">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#271719]">
                  {item.title}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#77716E]">
                  {item.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
