import Link from "next/link";
import {
  HelpCircle,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Settings,
  Globe,
  Eye,
  ShoppingCart,
  CreditCard,
  ShoppingBag,
  RefreshCw,
  PlayCircle,
  FlaskConical,
} from "lucide-react";
import type { PixelEventRecord } from "@/server/meta/pixel/pixel-settings";
import type { RecentTestDispatch } from "../_types/events.types";

interface TestEventsTabProps {
  testEventCode: string;
  simulating: boolean;
  simulatedEvent: string | null;
  recentTestDispatches: RecentTestDispatch[];
  testEvents: PixelEventRecord[];
  onSimulateEvent: (eventName: string) => void;
  onOpenGuideForTestCode: () => void;
}

const FUNNEL_SIMULATION_EVENTS = [
  { name: "PageView", desc: "A visitor opens a page", icon: Globe },
  { name: "ViewContent", desc: "A visitor views a product", icon: Eye },
  { name: "AddToCart", desc: "A product is added to the cart", icon: ShoppingCart },
  { name: "InitiateCheckout", desc: "Checkout is started", icon: CreditCard },
  { name: "Purchase", desc: "An order is placed (BDT 1,250 sample)", icon: ShoppingBag },
] as const;

const isAccepted = (status: string | undefined) => /accept|success|200/i.test(status ?? "");

/**
 * Sends sample events to Meta tagged with the saved Test Event Code, so they
 * show only in Meta Events Manager → Test events. Without a code the buttons
 * stay off: an untagged sample would count as a real visit or sale.
 */
export function TestEventsTab({
  testEventCode,
  simulating,
  simulatedEvent,
  recentTestDispatches,
  testEvents,
  onSimulateEvent,
  onOpenGuideForTestCode,
}: TestEventsTabProps) {
  const hasCode = Boolean(testEventCode.trim());
  const rows = [
    ...recentTestDispatches,
    ...testEvents.map((t) => ({
      eventName: t.name,
      eventId: t.eventId || t.id,
      fbtraceId: t.fbtraceId,
      status: t.status === "accepted" ? "Accepted by Meta" : t.status,
      timestamp: t.timestamp,
      source: t.source,
    })),
  ].slice(0, 10);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Test events</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Send a sample event from your server to Meta and check that Meta accepts it.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenGuideForTestCode}
          className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800 font-semibold cursor-pointer shrink-0"
        >
          <HelpCircle className="h-4 w-4" />
          <span>Where do I find the test code?</span>
        </button>
      </div>

      {/* One status box: what happens to a test event right now */}
      {hasCode ? (
        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <FlaskConical className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-semibold text-slate-900">
                Test code <code className="font-mono text-emerald-800">{testEventCode}</code> is saved
              </div>
              <p className="text-slate-600 mt-0.5">
                Events sent here appear only in Meta Events Manager → Test events. They do not count as real visits or
                sales, and ads do not learn from them.
              </p>
            </div>
          </div>
          <Link
            href="/admin/meta/settings?section=capi"
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition inline-flex items-center gap-1.5 shrink-0"
          >
            <Settings className="h-3.5 w-3.5 text-slate-500" />
            <span>Change test code</span>
          </Link>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-semibold text-slate-900">Add a test code to send test events</div>
              <p className="text-slate-600 mt-0.5">
                Without one, a test event would count as a real visit or sale in Meta and could mislead your ads. Copy the
                code from Meta Events Manager → Test events and save it in Settings.
              </p>
            </div>
          </div>
          <Link
            href="/admin/meta/settings?section=capi"
            className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition inline-flex items-center gap-1.5 shrink-0"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Add test code</span>
          </Link>
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Send a test event</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {FUNNEL_SIMULATION_EVENTS.map((ev) => {
            const EvIcon = ev.icon;
            const isThisSimulating = simulating && simulatedEvent === ev.name;
            return (
              <div
                key={ev.name}
                className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col justify-between"
              >
                <div>
                  <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
                    <EvIcon className="h-4 w-4" />
                  </div>
                  <div className="font-semibold text-sm text-slate-900">{ev.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{ev.desc}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onSimulateEvent(ev.name)}
                  disabled={simulating || !hasCode}
                  title={hasCode ? undefined : "Add a test code first"}
                  className="mt-4 w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                >
                  {isThisSimulating ? (
                    <>
                      <RefreshCw className="h-3 w-3 animate-spin" />
                      <span>Sending…</span>
                    </>
                  ) : (
                    <>
                      <PlayCircle className="h-3 w-3" />
                      <span>Send {ev.name}</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Recent test events</h3>
          <span className="text-xs text-slate-500">
            {rows.length === 0 ? "None yet" : `Latest ${rows.length}`}
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 overflow-x-auto text-xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-[11px]">
                <th className="py-2.5 px-3">Event</th>
                <th className="py-2.5 px-3">Event ID</th>
                <th className="py-2.5 px-3">Sent by</th>
                <th className="py-2.5 px-3" title="Meta's reference for this request, useful when contacting Meta support">
                  Meta reference
                </th>
                <th className="py-2.5 px-3">Result</th>
                <th className="py-2.5 px-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    {hasCode ? "No test events yet. Send one above." : "No test events yet."}
                  </td>
                </tr>
              ) : (
                rows.map((item, idx) => {
                  const ok = isAccepted(item.status);
                  return (
                    <tr key={`${item.eventId}-${idx}`} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{item.eventName}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 max-w-[220px] truncate" title={item.eventId}>
                        {item.eventId}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 capitalize">{item.source}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{item.fbtraceId || "—"}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            ok
                              ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                              : "text-rose-700 bg-rose-50 border-rose-200"
                          }`}
                        >
                          {ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                          <span>{item.status}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500 text-[11px] whitespace-nowrap">
                        {new Date(item.timestamp).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
