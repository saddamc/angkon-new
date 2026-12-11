import Link from "next/link";
import Image from "next/image";
import { Headphones, Lock, Phone } from "lucide-react";

export function CheckoutHeader() {
  return (
    <header className="border-b border-[#E9DCD5] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex min-h-[72px] max-w-[1160px] items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="group flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#781426] focus-visible:ring-offset-2"
        >
          <Image
            src="/logo.jpeg"
            alt="ANGKON"
            width={140}
            height={140}
            priority
            className="h-11 w-11 shrink-0 rounded-lg border border-[#E7BB65]/55 object-contain shadow-xs transition-transform duration-200 group-hover:scale-105 sm:h-12 sm:w-12"
          />
          <span className="flex flex-col">
            <span className="font-serif text-[19px] font-bold uppercase tracking-[0.22em] text-[#4B0B18] leading-none transition-colors group-hover:text-[#781426] sm:text-[22px]">
              ANGKON
            </span>
            <span className="mt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[#77716E] leading-none sm:text-[10px]">
              House of Modern Heritage
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-3 text-xs font-medium text-[#5C4A47] sm:gap-5 sm:text-[13px]">
          <span className="inline-flex items-center gap-1.5 text-[#271719]">
            <Lock aria-hidden="true" className="h-3.5 w-3.5 text-[#781426]" />
            <span>Secure Checkout</span>
          </span>

          <Link
            href="/contact"
            className="hidden items-center gap-1.5 transition hover:text-[#781426] sm:inline-flex"
          >
            <Headphones aria-hidden="true" className="h-3.5 w-3.5 text-[#781426]" />
            <span>Need Help?</span>
          </Link>

          <a
            href="tel:+8801338668899"
            className="hidden items-center gap-1.5 font-semibold text-[#271719] transition hover:text-[#781426] md:inline-flex"
          >
            <Phone aria-hidden="true" className="h-3.5 w-3.5 text-[#781426]" />
            <span>+880 1338-668899</span>
          </a>
        </div>
      </div>
    </header>
  );
}

export function CheckoutTitle() {
  return null;
}
