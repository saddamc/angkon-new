"use client";

import Link from "next/link";
import { BadgeCheck, CreditCard, FileText, PackageCheck, Phone, ShieldCheck, Truck } from "lucide-react";

const contact = {
  phone: "+880 1338-668899",
  phoneHref: "https://wa.me/8801338668899",
  email: "angkonofficial08@gmail.com",
};

export default function TermsAndConditionsPage() {
  return (
    <div className="min-h-screen bg-[#530911] text-white selection:bg-[#E1B76F] selection:text-[#230407]">
      <header className="border-b border-[#E1B76F]/20 bg-[#42070e] px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="mx-auto max-w-[1140px]">
          <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-xs text-white/70">
            <Link href="/" className="transition hover:text-[#E1B76F]">Home</Link>
            <span className="text-white/40">/</span>
            <span className="font-semibold text-white">Terms &amp; Conditions</span>
          </nav>
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#E1B76F]">Official Store Agreement</span>
          <h1 className="mt-2 font-serif text-3xl font-black tracking-tight text-white sm:text-4xl md:text-5xl">Terms &amp; Conditions</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/80">
            These terms explain how orders, payments, delivery, returns, and customer care work when you shop with ANGKON.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-[1140px] space-y-10 px-4 py-10 sm:px-6 md:py-14 lg:px-8">
        <section aria-label="Key customer commitments" className="grid gap-5 md:grid-cols-3">
          {[
            { icon: ShieldCheck, title: "Transparent shopping", text: "Product, price, delivery, and support information is provided before you place an order." },
            { icon: CreditCard, title: "Safe payment choices", text: "Choose Cash on Delivery where available or pay online through our secure payment gateway." },
            { icon: PackageCheck, title: "Fair issue resolution", text: "If an item arrives incorrect or damaged, our return and refund policy explains how we will help." },
          ].map(({ icon: Icon, title, text }) => (
            <article key={title} className="rounded-2xl border border-[#E1B76F]/25 bg-[#3b050b] p-6 shadow-md">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E1B76F]/30 bg-[#E1B76F]/15 text-[#E1B76F]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
              <h2 className="mt-4 font-serif text-lg font-bold text-white">{title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-white/70">{text}</p>
            </article>
          ))}
        </section>

        <section className="space-y-8 rounded-2xl border border-[#E1B76F]/25 bg-[#280504] p-6 text-sm leading-relaxed text-white/85 sm:p-8">
          <PolicySection number="01" title="Acceptance of these terms"><p>These terms apply when you browse, register an account, submit an order, or communicate an order through ANGKON&apos;s official website or official support channels. By placing an order, you confirm that the information you provide is accurate and that you are authorised to use the selected payment method.</p></PolicySection>
          <PolicySection number="02" title="Products, images & availability"><p>We work to present product images, sizes, colours, prices, and descriptions accurately. Colours and details can appear slightly different depending on lighting, fabric batches, or your screen. Product availability is confirmed when we process your order; an item may become unavailable before confirmation.</p></PolicySection>
          <PolicySection number="03" title="Prices & payment"><p>All store prices are shown in Bangladeshi Taka (BDT). The applicable delivery charge and available payment options are shown during checkout before you submit your order. Online payments are processed by the payment gateway; ANGKON does not ask for or store your card PIN or CVV.</p><p className="mt-3">Cash on Delivery is available only for eligible delivery locations and approved orders. For online payments, a payment is treated as complete only after gateway verification.</p></PolicySection>
          <PolicySection number="04" title="Order confirmation, changes & cancellation"><p>Submitting an order is a request to purchase, not an automatic guarantee of acceptance. We may contact you to verify order, delivery, or payment details before dispatch. Please contact us promptly if you need to correct or cancel an order; we will try to help when the parcel has not yet been dispatched.</p><p className="mt-3">We may decline, cancel, or limit an order where details cannot be verified, stock is unavailable, a pricing or technical error occurred, or there is reasonable concern about misuse or fraud. If a verified online payment has been taken for an order we cancel, the refund process follows our return and refund policy.</p></PolicySection>
          <PolicySection number="05" title="Delivery & receiving your order"><p>Delivery times are estimates and can vary with location, courier operations, weather, public holidays, or events outside our reasonable control. Please provide a reachable phone number and a complete delivery address so our courier partner can contact you when needed.</p><p className="mt-3">Check the parcel exterior, shipping label, and item details when it arrives. If there is visible damage, tampering, or a clear mismatch, tell the rider and contact ANGKON support as soon as possible. Delivery rates and service details are published in our <Link href="/delivery-time" className="font-semibold text-[#E1B76F] underline underline-offset-2 hover:text-white">Shipping &amp; Delivery Policy</Link>.</p></PolicySection>
          <PolicySection number="06" title="Returns, exchanges & refunds"><p>Return, exchange, and refund eligibility depends on the item condition, the reason for the request, and the reporting window. Please keep the product unused and preserve its original tags and packaging while a request is being reviewed. Full requirements, exclusions, and support steps are set out in our <Link href="/return-refund-policy" className="font-semibold text-[#E1B76F] underline underline-offset-2 hover:text-white">Return &amp; Refund Policy</Link>.</p></PolicySection>
          <PolicySection number="07" title="Responsible use of our store"><p>You must not use the store to submit false orders, interfere with checkout or site security, copy or misuse ANGKON content, or use another person&apos;s information or payment method without permission. We may restrict access or future order options where this is necessary to protect customers, couriers, or the business.</p></PolicySection>
          <PolicySection number="08" title="Privacy, updates & contact"><p>Our handling of personal information is described in the <Link href="/privacy-policy" className="font-semibold text-[#E1B76F] underline underline-offset-2 hover:text-white">Privacy &amp; Data Protection Policy</Link>. We may update these terms to reflect changes to our services, operations, or applicable requirements; the latest version will always be posted on this page.</p><p className="mt-3">For an order question or concern, contact ANGKON before opening a payment dispute so we have an opportunity to review and resolve the matter.</p></PolicySection>
        </section>

        <section className="rounded-2xl border border-[#E1B76F]/30 bg-[#35060a] p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div><div className="flex items-center gap-2 text-[#E1B76F]"><BadgeCheck className="h-5 w-5" aria-hidden="true" /><span className="text-xs font-bold uppercase tracking-wider">Need help with an order?</span></div><h2 className="mt-3 font-serif text-2xl font-bold text-white">ANGKON customer support</h2><p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">For order changes, delivery support, or policy questions, contact our official team with your order number where available.</p></div>
            <div className="shrink-0 space-y-2 text-sm"><a href={contact.phoneHref} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-semibold text-white transition hover:text-[#E1B76F]"><Phone className="h-4 w-4 text-[#E1B76F]" aria-hidden="true" />{contact.phone}</a><a href={`mailto:${contact.email}`} className="flex items-center gap-2 font-semibold text-white transition hover:text-[#E1B76F]"><FileText className="h-4 w-4 text-[#E1B76F]" aria-hidden="true" />{contact.email}</a><span className="flex items-center gap-2 text-white/75"><Truck className="h-4 w-4 text-[#E1B76F]" aria-hidden="true" />Niketan, Gulshan, Dhaka</span></div>
          </div>
        </section>
        <p className="text-center text-xs text-white/50">Last updated: December 2026 · ANGKON</p>
      </main>
    </div>
  );
}

function PolicySection({ number, title, children }: { number: string; title: string; children: React.ReactNode }) {
  return <section className="border-b border-[#E1B76F]/15 pb-8 last:border-b-0 last:pb-0"><h2 className="flex items-center gap-2 font-serif text-lg font-bold text-white sm:text-xl"><span className="text-[#E1B76F]">{number}.</span>{title}</h2><div className="mt-3 text-white/80">{children}</div></section>;
}
