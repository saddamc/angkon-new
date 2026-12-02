import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";

export function CheckoutHeader() {
  return (
    <header className="border-b border-[#E9DCD5] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="font-serif text-xl font-bold uppercase tracking-[0.24em] text-[#4B0B18] transition hover:text-[#781426] sm:text-2xl"
        >
          ANGKON
        </Link>

        <Link
          href="/products"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#77716E] transition hover:text-[#781426] sm:text-sm"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Continue Shopping</span>
        </Link>
      </div>
    </header>
  );
}

export function CheckoutTitle() {
  return (
    <div className="mb-5 flex items-center gap-3.5 sm:mb-6">
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E9DCD5] bg-white text-[#781426] shadow-2xs"
      >
        <Lock className="h-4 w-4" />
      </span>
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#271719] sm:text-[28px]">
          Secure Checkout
        </h1>
        <p className="mt-0.5 text-xs text-[#77716E] sm:text-sm">
          Complete your order in 2 simple steps.
        </p>
      </div>
    </div>
  );
}
