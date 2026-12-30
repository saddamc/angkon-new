"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  TRACKING_CONSENT_EVENT,
  writeTrackingConsent,
} from "@/lib/tracking-consent";

/**
 * Notice for Meta tracking. Tracking is on by default; "কুকি বন্ধ করুন" (decline) turns it off.
 * Never opens by itself (owner's choice, 2026-12-30): only the "Cookie settings" links in the
 * footer and on the privacy page open it, through `openTrackingConsentSettings()`.
 * Never shown in the admin area.
 */
export function TrackingConsentBanner() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (detail?.open) setOpen(true);
    };
    window.addEventListener(TRACKING_CONSENT_EVENT, onChange);
    return () => window.removeEventListener(TRACKING_CONSENT_EVENT, onChange);
  }, []);

  const showing = open && !pathname?.startsWith("/admin");

  // Mark the page while the banner is on screen, so corner widgets (WhatsApp, cart) can step aside.
  useEffect(() => {
    const root = document.documentElement;
    if (showing) root.dataset.consentBanner = "open";
    else delete root.dataset.consentBanner;
    return () => {
      delete root.dataset.consentBanner;
    };
  }, [showing]);

  if (!showing) return null;

  const choose = (choice: "granted" | "denied") => {
    writeTrackingConsent(choice);
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="কুকি সেটিংস"
      lang="bn"
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-xl rounded-xl border border-[#E1B76F]/40 bg-[#42070e] p-4 text-white shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-4"
    >
      <p className="text-sm leading-relaxed">
        বিজ্ঞাপনের জন্য আমরা Meta কুকি ব্যবহার করি। না চাইলে বন্ধ করতে পারেন।{" "}
        <Link href="/privacy-policy" className="text-[#E1B76F] underline underline-offset-2">
          প্রাইভেসি পলিসি
        </Link>
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => choose("denied")}
          className="h-10 rounded-full border border-white/50 px-5 text-sm font-medium text-white transition hover:bg-white/10"
        >
          কুকি বন্ধ করুন
        </button>
        <button
          type="button"
          onClick={() => choose("granted")}
          className="h-10 rounded-full bg-[#E1B76F] px-5 text-sm font-bold text-[#230407] transition hover:bg-[#d4a75c]"
        >
          ঠিক আছে
        </button>
      </div>
    </div>
  );
}

export default TrackingConsentBanner;
