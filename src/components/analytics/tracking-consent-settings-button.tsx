"use client";

import { openTrackingConsentSettings } from "@/lib/tracking-consent";

/** Reopens the Meta tracking consent banner so a visitor can change their choice. */
export function TrackingConsentSettingsButton({
  label = "Cookie settings",
  className = "text-sm font-bold text-[#E1B76F] underline underline-offset-2",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={openTrackingConsentSettings}
      className={className}
    >
      {label}
    </button>
  );
}

export default TrackingConsentSettingsButton;
