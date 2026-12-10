import Link from "next/link";
import { ArrowRight, ShoppingBag } from "lucide-react";
import { CheckoutHeader } from "./checkout-header";
import { CartStockNotice } from "@/components/cart/cart-stock-notice";

export function EmptyBagView() {
  return (
    <div className="min-h-screen bg-[#FAF7F3] text-[#271719]">
      <CheckoutHeader />
      <main className="mx-auto flex max-w-lg flex-col items-center justify-center px-4 py-20 text-center">
        <CartStockNotice className="mb-6 w-full text-left" />
        <div className="rounded-2xl border border-[#E9DCD5] bg-white px-8 py-12 shadow-[0_2px_16px_-4px_rgba(39,23,25,0.06)]">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#EAD0CD] bg-[#F9EBEA] text-[#781426]">
            <ShoppingBag className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-serif text-2xl font-bold text-[#271719]">
            Your Shopping Bag is Empty
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#77716E]">
            Add a piece from our curated collection before proceeding to
            checkout.
          </p>
          <Link
            href="/products"
            className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#781426] px-7 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#4B0B18]"
          >
            <span>Explore Collection</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </main>
    </div>
  );
}
