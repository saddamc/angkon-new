"use client";

import { Send } from "lucide-react";
import type { FormEvent } from "react";
import { buildContactWhatsAppUrl } from "@/lib/contact-whatsapp";

const LABEL = "block text-[11px] font-bold uppercase tracking-wider text-white/80 mb-1.5";
const FIELD =
  "w-full rounded-xl border border-[#E1B76F]/30 bg-[#2d0302] px-4 py-3 text-[14px] text-white placeholder-[#E1B76F]/40 focus:border-[#E1B76F] focus:outline-none";

/**
 * Contact form: on submit it opens WhatsApp with the visitor's details
 * already typed. Nothing is sent to our server.
 */
export function ContactWhatsAppForm() {
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const url = buildContactWhatsAppUrl({
      name: String(data.get("name") ?? ""),
      phone: String(data.get("phone") ?? ""),
      email: String(data.get("email") ?? ""),
      message: String(data.get("message") ?? ""),
    });
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="contact-name" className={LABEL}>
            Full Name *
          </label>
          <input id="contact-name" name="name" type="text" autoComplete="name" placeholder="Your Name" className={FIELD} required />
        </div>

        <div>
          <label htmlFor="contact-phone" className={LABEL}>
            Phone / WhatsApp Number *
          </label>
          <input id="contact-phone" name="phone" type="tel" autoComplete="tel" placeholder="01XXXXXXXXX" className={FIELD} required />
        </div>
      </div>

      <div>
        <label htmlFor="contact-email" className={LABEL}>
          Email Address
        </label>
        <input id="contact-email" name="email" type="email" autoComplete="email" placeholder="you@domain.com" className={FIELD} />
      </div>

      <div>
        <label htmlFor="contact-message" className={LABEL}>
          Your Message or Inquiry *
        </label>
        <textarea
          id="contact-message"
          name="message"
          rows={4}
          placeholder="How can our customer concierge team assist you today?"
          className={FIELD}
          required
        />
      </div>

      <button
        type="submit"
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#530911] border border-[#E1B76F]/60 py-3.5 text-[14px] font-black uppercase text-white hover:bg-[#680c16] hover:border-[#E1B76F] transition shadow-md"
      >
        <Send className="h-4 w-4" />
        Send via WhatsApp
      </button>
      <p className="text-center text-[12px] text-white/70">Opens WhatsApp with your message ready to send.</p>
    </form>
  );
}
