import { AlertTriangle, CheckCircle2, Server, ShieldCheck, AlertCircle, Info } from "lucide-react";
import type { EventDiagnostic } from "@/lib/meta/event-diagnostics";
import type { DeliveryStats } from "../_types/events.types";

interface DiagnosticsTabProps {
  diagnostics: EventDiagnostic[];
  loading: boolean;
  deliveryStats: DeliveryStats | null;
  drainingQueue: boolean;
  retryingQueue: boolean;
  onDrainQueue: () => void;
  onRetryFailedQueue: () => void;
}

/** What the server sends to Meta with each event, as built by src/server/meta/capi/event-builder.ts. */
const SENT_IDENTIFIERS = [
  { name: "Email and phone", how: "Hashed (SHA-256) before sending, when the shopper gives them" },
  { name: "Name, city, postcode and country", how: "Hashed (SHA-256) before sending, when known" },
  { name: "Browser ID (fbp) and click ID (fbc)", how: "Read from Meta's cookies on your site" },
  { name: "IP address and browser", how: "Sent together; the browser is never sent without the IP" },
];

export function DiagnosticsTab({
  diagnostics,
  loading,
  deliveryStats,
  drainingQueue,
  retryingQueue,
  onDrainQueue,
  onRetryFailedQueue,
}: DiagnosticsTabProps) {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.filter((d) => d.severity === "warning").length;
  const notes = diagnostics.length - errors - warnings;
  const STYLE = {
    error: { border: "border-rose-200", icon: "bg-rose-50 text-rose-600", pill: "bg-rose-50 text-rose-700", label: "Fix" },
    warning: { border: "border-amber-200", icon: "bg-amber-50 text-amber-600", pill: "bg-amber-50 text-amber-800", label: "Review" },
    info: { border: "border-slate-200", icon: "bg-slate-50 text-slate-500", pill: "bg-slate-100 text-slate-600", label: "Note" },
  } as const;

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Diagnostics</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Problems found in your event setup and delivery, with what to do about each one.
            </p>
          </div>
          {!loading && diagnostics.length > 0 && (
            <div className="text-sm text-slate-600">
              {errors > 0 && <span className="font-semibold text-rose-700">{errors} to fix</span>}
              {errors > 0 && warnings > 0 && <span className="text-slate-300"> · </span>}
              {warnings > 0 && <span className="font-semibold text-amber-700">{warnings} to review</span>}
              {errors + warnings > 0 && notes > 0 && <span className="text-slate-300"> · </span>}
              {notes > 0 && <span className="font-semibold text-slate-500">{notes} {notes === 1 ? "note" : "notes"}</span>}
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            Checking your setup…
          </div>
        ) : errors + warnings === 0 && notes === 0 ? (
          <div className="p-8 text-center bg-emerald-50/50 rounded-xl border border-emerald-200/70">
            <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto mb-2" />
            <div className="font-semibold text-slate-900">No problems found</div>
            <p className="text-sm text-slate-500 mt-1">
              Events are being sent, nothing has failed, and match quality is fine.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {diagnostics.map((d) => (
              <li key={d.id} className={`p-4 rounded-xl border bg-white flex gap-3 ${STYLE[d.severity].border}`}>
                <div className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${STYLE[d.severity].icon}`}>
                  {d.severity === "error" ? (
                    <AlertCircle className="h-5 w-5" />
                  ) : d.severity === "warning" ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <Info className="h-5 w-5" />
                  )}
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{d.title}</h3>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STYLE[d.severity].pill}`}>
                      {STYLE[d.severity].label}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600">{d.detail}</p>
                  <p className="text-sm text-slate-900">
                    <span className="font-semibold">What to do: </span>
                    {d.action}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-5 rounded-2xl border border-slate-200/90 bg-white space-y-3 shadow-2xs">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Server className="h-4 w-4 text-purple-600" />
            <span>Send queue</span>
          </h3>
          <p className="text-sm text-slate-500">
            Server events wait here if Meta is slow, and are retried automatically.
          </p>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: "Waiting", value: (deliveryStats?.queued ?? 0) + (deliveryStats?.retrying ?? 0) },
              { label: "Sent", value: deliveryStats?.accepted ?? 0 },
              { label: "Failed", value: deliveryStats?.failed ?? 0, bad: (deliveryStats?.failed ?? 0) > 0 },
            ].map((s) => (
              <div key={s.label} className="p-3 rounded-xl bg-slate-50">
                <dt className="text-xs text-slate-500">{s.label}</dt>
                <dd className={`text-lg font-bold ${s.bad ? "text-rose-700" : "text-slate-900"}`}>
                  {deliveryStats ? s.value.toLocaleString() : "—"}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onDrainQueue}
              disabled={drainingQueue}
              className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition cursor-pointer"
            >
              {drainingQueue ? "Sending…" : "Send queued events now"}
            </button>
            <button
              type="button"
              onClick={onRetryFailedQueue}
              disabled={retryingQueue || (deliveryStats?.failed ?? 0) === 0}
              className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold transition cursor-pointer"
            >
              {retryingQueue ? "Retrying…" : "Retry failed events"}
            </button>
          </div>
        </section>

        <section className="p-5 rounded-2xl border border-slate-200/90 bg-white space-y-3 shadow-2xs">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Customer details sent with each event</span>
          </h3>
          <p className="text-sm text-slate-500">
            These help Meta match an event to a person. Personal details are hashed so Meta never sees them in plain text.
          </p>
          <ul className="divide-y divide-slate-100 text-sm">
            {SENT_IDENTIFIERS.map((row) => (
              <li key={row.name} className="py-2">
                <div className="font-medium text-slate-900">{row.name}</div>
                <div className="text-slate-500">{row.how}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
