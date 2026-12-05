import Link from "next/link";
import { Settings, CheckCircle2, CircleSlash } from "lucide-react";
import type { PublicAdminPixelSettings } from "@/server/meta/pixel/pixel-settings";

interface EventsSettingsTabProps {
  pixelId: string;
  settings: PublicAdminPixelSettings | null;
  testEventCode: string;
}

/** The per-event switches saved in Meta Suite Settings. */
const EVENT_SWITCHES = [
  { name: "PageView", desc: "Page visits", key: "trackPageView" },
  { name: "ViewContent", desc: "Product views", key: "trackViewContent" },
  { name: "AddToCart", desc: "Added to cart", key: "trackAddToCart" },
  { name: "InitiateCheckout", desc: "Checkout started", key: "trackInitiateCheckout" },
  { name: "Purchase", desc: "Orders placed", key: "trackPurchase" },
] as const;

type Tone = "good" | "warn" | "off";
const TONES: Record<Tone, string> = {
  good: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warn: "bg-amber-50 text-amber-800 border-amber-200",
  off: "bg-slate-100 text-slate-600 border-slate-200",
};

function StatusCard({
  title,
  badge,
  tone,
  value,
  mono = true,
  note,
}: {
  title: string;
  badge: string;
  tone: Tone;
  value: string;
  mono?: boolean;
  note: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-slate-900">{title}</span>
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${TONES[tone]}`}>
          {badge}
        </span>
      </div>
      <div className={`${mono ? "font-mono" : ""} text-base font-semibold text-slate-900 break-all`}>{value}</div>
      <p className="text-xs text-slate-500 leading-relaxed">{note}</p>
    </div>
  );
}

/**
 * Read-only summary of the saved event settings. Everything here is changed
 * in Meta Suite Settings; this tab only reports what is saved.
 */
export function EventsSettingsTab({ pixelId, settings, testEventCode }: EventsSettingsTabProps) {
  const loaded = settings !== null;
  const enabled = Boolean(settings?.enabled);
  const switchesOn = EVENT_SWITCHES.filter((e) => settings?.[e.key] !== false).length;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Settings</h2>
          <p className="text-sm text-slate-500 mt-0.5 max-w-2xl">
            What is saved for event tracking right now. To change anything, open Meta Suite Settings.
          </p>
        </div>
        <Link
          href="/admin/meta/settings?section=dataset"
          className="inline-flex items-center gap-2 rounded-xl bg-[#1877F2] hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2.5 transition shrink-0"
        >
          <Settings className="h-4 w-4" />
          <span>Open Meta Suite Settings</span>
        </Link>
      </div>

      {!loaded ? (
        <div className="p-8 text-center text-sm text-slate-500 bg-white rounded-2xl border border-slate-200/90">
          Loading settings…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatusCard
              title="Dataset (Pixel ID)"
              badge={!pixelId ? "Not set" : enabled ? "Tracking on" : "Tracking off"}
              tone={!pixelId ? "off" : enabled ? "good" : "warn"}
              value={pixelId || "Not set"}
              note={
                !pixelId
                  ? "No events are sent until a Dataset ID is saved."
                  : enabled
                    ? "The Meta Pixel loads on every page of your store."
                    : "Tracking is switched off, so the pixel does not load and no events are sent."
              }
            />
            <StatusCard
              title="Conversions API token"
              badge={settings.hasCapiAccessToken ? "Saved" : "Not saved"}
              tone={settings.hasCapiAccessToken ? "good" : "warn"}
              value={settings.hasCapiAccessToken ? settings.maskedCapiAccessToken : "Not saved"}
              note={
                settings.hasCapiAccessToken
                  ? "Your server also sends each event to Meta. The token is stored encrypted and only the first and last characters are shown."
                  : "Only the browser pixel sends events. Ad blockers and iPhone privacy settings stop many of those."
              }
            />
            <StatusCard
              title="Test event code"
              badge={testEventCode ? "Saved" : "Not saved"}
              tone={testEventCode ? "good" : "off"}
              value={testEventCode || "Not saved"}
              note={
                testEventCode
                  ? "Test events from the Test events tab appear only in Meta's Test events view."
                  : "Needed only for sending test events. Real store events never use it."
              }
            />
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Events sent to Meta</h3>
              <span className="text-xs text-slate-500">
                {switchesOn} of {EVENT_SWITCHES.length} switched on
              </span>
            </div>
            <ul className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {EVENT_SWITCHES.map((ev) => {
                const on = settings[ev.key] !== false;
                return (
                  <li
                    key={ev.name}
                    className={`p-3 rounded-xl border space-y-1 ${
                      on ? "border-emerald-100 bg-emerald-50/40" : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <div className={`flex items-center gap-1.5 text-xs font-semibold ${on ? "text-emerald-900" : "text-slate-600"}`}>
                      {on ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <CircleSlash className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                      <span>{ev.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {ev.desc} · {on ? "On" : "Off"}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
