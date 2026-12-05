import { Fragment } from "react";
import {
  Activity,
  TrendingUp,
  Search,
  CheckCircle2,
  ChevronRight,
  CheckCheck,
  FileJson,
  Copy,
  Check,
} from "lucide-react";
import { InfoPopover } from "@/components/admin/meta/info-popover";
import { PerformanceChart, type PerformanceDataPoint } from "@/components/admin/meta/performance-chart";
import { scoreLabel } from "@/components/admin/meta/meta-ui";
import type { PixelEventRecord } from "@/server/meta/pixel/pixel-settings";
import type {
  MetaEventRow,
  DeliveryStats,
  DeduplicationStats,
  ChannelStats,
} from "../_types/events.types";

interface TelemetryTabProps {
  totalEventsCount: number;
  channelStats: ChannelStats | null;
  deliveryStats: DeliveryStats | null;
  deduplicationStats: DeduplicationStats | null;
  emqState: {
    status: string;
    report?: {
      compositeScore: number | null;
      events: any[];
      fetchedAt?: string;
    };
    message?: string;
  };
  emqScore: number | null;
  emqEvents: any[];
  bestEmqEvent: any;
  hasCapiToken: boolean;
  /** Rows after the table's search and channel filter. */
  metaEventsRows: MetaEventRow[];
  /** Every row, unfiltered; used for counts that must not change with the filter. */
  allMetaEventsRows: MetaEventRow[];
  /** Whether Meta's own per-event counts could be read. */
  metaVolumesStatus: string;
  eventStats: Record<string, number>;
  activeChartMetric: "events" | "revenue" | "orders";
  setActiveChartMetric: (m: "events" | "revenue" | "orders") => void;
  chartPeriod: "today" | "7d" | "28d" | "month" | "year";
  setChartPeriod: (p: "today" | "7d" | "28d" | "month" | "year") => void;
  timeseries: PerformanceDataPoint[];
  loadingTimeseries: boolean;
  eventsTableSearch: string;
  setEventsTableSearch: (s: string) => void;
  eventsTableFilter: "ALL" | "BROWSER" | "SERVER";
  setEventsTableFilter: (f: "ALL" | "BROWSER" | "SERVER") => void;
  expandedMetaEvent: string | null;
  setExpandedMetaEvent: (id: string | null) => void;
  onOpenEventDrawer: (row: MetaEventRow) => void;
  events: PixelEventRecord[];
  copiedPayloadId: string | null;
  onCopyPayload: (id: string, text: string) => void;
  formatMetaReported: (eventName: string, value: number | null) => string;
}

export function TelemetryTab({
  totalEventsCount,
  channelStats,
  deliveryStats,
  deduplicationStats,
  emqState,
  emqScore,
  emqEvents,
  bestEmqEvent,
  hasCapiToken,
  metaEventsRows,
  allMetaEventsRows,
  metaVolumesStatus,
  eventStats,
  activeChartMetric,
  setActiveChartMetric,
  chartPeriod,
  setChartPeriod,
  timeseries,
  loadingTimeseries,
  eventsTableSearch,
  setEventsTableSearch,
  eventsTableFilter,
  setEventsTableFilter,
  expandedMetaEvent,
  setExpandedMetaEvent,
  onOpenEventDrawer,
  events,
  copiedPayloadId,
  onCopyPayload,
  formatMetaReported,
}: TelemetryTabProps) {
  const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString() : "—");
  const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—");
  const unpaired = (deduplicationStats?.browserOnlyCount ?? 0) + (deduplicationStats?.serverOnlyCount ?? 0);
  const dedupRate = deduplicationStats?.dedupRate ?? null;
  const productionRowCount = allMetaEventsRows.filter((r) => r.name !== "TestEvent").length;
  const isFiltered = metaEventsRows.length !== allMetaEventsRows.length;
  const metaCountsReady = metaVolumesStatus === "ready";
  const metaCountsNote =
    metaVolumesStatus === "no-permission"
      ? "Meta's own counts are hidden because the saved token lacks the read_insights permission. The counts below are from your store's event log."
      : metaVolumesStatus === "loading"
        ? "Loading Meta's own counts…"
        : "Meta's own counts are unavailable right now. The counts below are from your store's event log.";

  return (
    <div className="space-y-6">
      {/* 4 EXECUTIVE TELEMETRY KPI SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Events */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Events recorded</span>
            <InfoPopover
              title="Events recorded"
              description="Shopper actions your store recorded in the last 28 days (page views, product views, add to cart, checkout and purchases). Test events are not counted."
              whyNeeded="Meta needs a steady flow of events to learn who is likely to buy."
              businessImpact="More events help campaigns finish the learning phase sooner."
            />
          </div>
          <div>
            <div className="text-2xl font-bold text-slate-900 tracking-tight">
              {totalEventsCount.toLocaleString()}
            </div>
            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-600 font-medium">
              <span>{n(channelStats?.browserCount ?? 0)} from the browser · {n(channelStats?.serverCount ?? 0)} from the server</span>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Server events accepted by Meta</span>
            <span
              className={`font-semibold ${
                typeof deliveryStats?.deliverySuccessRate === "number" && deliveryStats.deliverySuccessRate < 95
                  ? "text-amber-700"
                  : "text-emerald-700"
              }`}
            >
              {typeof deliveryStats?.deliverySuccessRate === "number" ? `${deliveryStats.deliverySuccessRate}%` : "—"}
            </span>
          </div>
        </div>

        {/* Card 2: Event Match Quality (EMQ) */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Match quality</span>
            <InfoPopover
              title="Event Match Quality (EMQ)"
              description="Meta's score from 0 to 10 for how well the customer details sent with each event (email, phone, city, postcode) match people on Facebook and Instagram."
              whyNeeded="Meta can only credit an ad with a sale when it can match the event to a person."
              businessImpact="Better matching usually lowers the cost of each sale."
              actionableTip="Ensure both phone and email are collected during checkout for maximum match quality."
            />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tracking-tight">
                {emqState.status === "loading"
                  ? "…"
                  : emqScore !== null
                    ? emqScore.toFixed(1)
                    : "—"}
              </span>
              <span className="text-xs font-semibold text-slate-400">/ 10</span>
              {emqScore !== null ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {scoreLabel(emqScore, 10)}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-50 text-slate-500 border border-slate-200">
                  {emqState.status === "error" ? "Unavailable" : emqState.status === "loading" ? "Loading" : "No score yet"}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 truncate">
              {emqState.status === "ready"
                ? (() => {
                    const scored = emqEvents.filter((e) => e.score !== null).length;
                    return `${scored} event${scored === 1 ? "" : "s"} scored by Meta`;
                  })()
                : emqState.status === "error"
                  ? emqState.message
                  : "Loading Meta's score…"}
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between gap-2">
            <span>Highest score</span>
            <span className="font-bold text-blue-600 truncate">
              {bestEmqEvent
                ? `${bestEmqEvent.eventName} · ${(bestEmqEvent.score ?? 0).toFixed(1)} / 10`
                : "—"}
            </span>
          </div>
        </div>

        {/* Card 3: CAPI Deduplication */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Counted once</span>
            <InfoPopover
              title="Browser and server pairs"
              description="Most actions are sent twice: by the pixel in the browser and by your server. Both copies carry the same event_id, so Meta keeps one and drops the other."
              whyNeeded="Without pairing, Meta would count the same order twice."
              businessImpact="Keeps purchase counts and return on ad spend accurate."
              actionableTip="A high share of events sent by only one channel usually means the browser and server are not sending the same event_id."
            />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span
                className={`text-2xl font-bold tracking-tight ${
                  dedupRate === null ? "text-slate-900" : dedupRate >= 90 ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {dedupRate === null ? "—" : `${dedupRate}%`}
              </span>
              <span className="text-xs font-semibold text-slate-400">paired</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {n(deduplicationStats?.pairedCount ?? 0)} sent by both browser and server
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Sent by only one channel</span>
            <span className={`font-semibold ${unpaired > 0 ? "text-amber-700" : "text-slate-700"}`}>
              {deduplicationStats ? n(unpaired) : "—"}
            </span>
          </div>
        </div>

        {/* Card 4: Channel Delivery Mix */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Browser vs server</span>
            <InfoPopover
              title="Where events come from"
              description="The share of events sent by the Meta Pixel in the shopper's browser versus by your server through the Conversions API."
              whyNeeded="Ad blockers and iPhone privacy settings stop many browser events. The server still sends them."
              businessImpact="Fewer lost sales in your ad reports."
            />
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-bold text-slate-900">
                {channelStats?.browserRatio !== null && channelStats?.browserRatio !== undefined
                  ? `${channelStats.browserRatio}% browser`
                  : "— browser"}
              </span>
              <span className="text-sm font-bold text-purple-700">
                {channelStats?.serverRatio !== null && channelStats?.serverRatio !== undefined
                  ? `${channelStats.serverRatio}% server`
                  : "— server"}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex mt-2">
              <div
                className="bg-[#70C5F7] h-full transition-all duration-300"
                style={{ width: `${channelStats?.browserRatio ?? 0}%` }}
                title="Browser Pixel"
              />
              <div
                className="bg-purple-600 h-full transition-all duration-300"
                style={{ width: `${channelStats?.serverRatio ?? 0}%` }}
                title="Conversions API"
              />
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Conversions API token</span>
            <span className={`font-semibold ${hasCapiToken ? "text-emerald-700" : "text-rose-700"}`}>
              {hasCapiToken ? "Saved" : "Not saved"}
            </span>
          </div>
        </div>
      </div>

      {/* E-COMMERCE CONVERSION PROGRESSION RATIOS */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-blue-600" />
            <span>Shopper journey</span>
          </h3>
          <span className="text-[11px] text-slate-500 font-medium">
            Same 28-day window as Meta Events Manager
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          {[
            { label: "Page views", value: eventStats.PageView || 0, note: "Starting point", tone: "text-slate-400" },
            { label: "Product views", value: eventStats.ViewContent || 0, note: `${pct(eventStats.ViewContent || 0, eventStats.PageView || 0)} of page views`, tone: "text-blue-700" },
            { label: "Added to cart", value: eventStats.AddToCart || 0, note: `${pct(eventStats.AddToCart || 0, eventStats.ViewContent || 0)} of product views`, tone: "text-purple-700" },
            { label: "Checkout started", value: eventStats.InitiateCheckout || 0, note: `${pct(eventStats.InitiateCheckout || 0, eventStats.AddToCart || 0)} of carts`, tone: "text-amber-700" },
            { label: "Purchases", value: eventStats.Purchase || 0, note: `${pct(eventStats.Purchase || 0, eventStats.InitiateCheckout || 0)} of checkouts`, tone: "text-emerald-700" },
          ].map((step, i) => (
            <div key={step.label} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <div className="text-[11px] text-slate-500">
                {i + 1}. {step.label}
              </div>
              <div className="text-base font-bold text-slate-900 mt-0.5">{step.value.toLocaleString()}</div>
              <div className={`text-[11px] mt-1 font-semibold ${step.tone}`}>{step.note}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Section 1: Full-Width Shadcn Performance Chart & Metadata Sidebar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Activity className="h-4 w-4 text-blue-600" />
            <span>Activity over time</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Chart metric">
            {(
              [
                { key: "events", label: "Events", dot: "bg-[#70C5F7]" },
                { key: "revenue", label: "Store revenue", dot: "bg-blue-600" },
                { key: "orders", label: "Purchases", dot: "bg-emerald-500" },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={activeChartMetric === m.key}
                onClick={() => setActiveChartMetric(m.key)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                  activeChartMetric === m.key
                    ? "bg-[#EBF5FB] text-blue-700 border border-blue-200"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${m.dot}`} />
                <span>{m.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Shadcn/Recharts Interactive Chart */}
        <div className="pt-2">
          <PerformanceChart
            period={chartPeriod}
            onPeriodChange={setChartPeriod}
            data={timeseries}
            loading={loadingTimeseries}
            activeMetric={activeChartMetric}
          />
        </div>
      </div>

      {/* Section 2: Authentic Events Table with Search & Channel Filter */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {/* Table Controls Bar */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-slate-900 text-sm sm:text-base">Events</h3>
            <span className="text-xs text-slate-500 font-medium bg-slate-100 px-2 py-0.5 rounded-full">
              {isFiltered
                ? `${metaEventsRows.length} of ${allMetaEventsRows.length} shown`
                : `${productionRowCount} tracked${allMetaEventsRows.length > productionRowCount ? " + test" : ""}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {/* Filter: ALL | BROWSER | SERVER */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              {(["ALL", "BROWSER", "SERVER"] as const).map((filterVal) => (
                <button
                  key={filterVal}
                  type="button"
                  onClick={() => setEventsTableFilter(filterVal)}
                  className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                    eventsTableFilter === filterVal
                      ? "bg-white text-blue-700 shadow-2xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {filterVal === "ALL" ? "All" : filterVal === "BROWSER" ? "Browser" : "Server"}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative min-w-[180px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={eventsTableSearch}
                onChange={(e) => setEventsTableSearch(e.target.value)}
                placeholder="Search events"
                aria-label="Search events"
                className="w-full h-8 pl-8 pr-3 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 bg-white"
              />
            </div>
          </div>
        </div>

        {!metaCountsReady && (
          <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-100 text-xs text-slate-600">
            {metaCountsNote}
          </div>
        )}

        {/* Table Rows */}
        {metaEventsRows.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            No events match {eventsTableSearch.trim() ? `“${eventsTableSearch.trim()}”` : "this filter"}.
          </div>
        )}
        <div className={`overflow-x-auto ${metaEventsRows.length === 0 ? "hidden" : ""}`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-600 font-bold text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4">Event</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Step</th>
                <th className="py-3 px-4">Sent by</th>
                <th className="py-3 px-4">Match quality</th>
                <th className="py-3 px-4 text-right">Count</th>
                <th className="py-3 px-4">Last seen</th>
                <th className="py-3 px-4 text-right"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {metaEventsRows.map((row) => {
                const IconComp = row.icon;
                const isExpanded = expandedMetaEvent === row.id;
                const formattedTotal = typeof row.total === "number" ? row.total.toLocaleString() : "0";

                return (
                  <Fragment key={row.id}>
                    <tr
                      onClick={() => setExpandedMetaEvent(isExpanded ? null : row.id)}
                      className={`hover:bg-slate-50/80 transition cursor-pointer ${
                        isExpanded ? "bg-blue-50/40" : ""
                      }`}
                    >
                      {/* 1. Event Name */}
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100">
                            <IconComp className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="text-slate-900 font-bold text-xs">{row.displayName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{row.name}</div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Status */}
                      <td className="py-3.5 px-4">
                        {row.name === "TestEvent" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-slate-50 px-2 py-0.5 rounded-full border border-slate-200 whitespace-nowrap">
                            Test only
                          </span>
                        ) : (row.total ?? 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap">
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            <span>Receiving</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 whitespace-nowrap">
                            None in 28 days
                          </span>
                        )}
                      </td>

                      {/* 3. Funnel Step */}
                      <td className="py-3.5 px-4">
                        <div className="text-slate-700 text-xs font-medium">
                          {row.funnelName}
                        </div>
                      </td>

                      {/* 4. Delivery Channel */}
                      <td className="py-3.5 px-4">
                        <div className="space-y-1">
                          <div className="h-1.5 w-24 rounded-full bg-slate-100 overflow-hidden flex">
                            <div
                              className="bg-[#70C5F7] h-full"
                              style={{ width: `${row.browserPct}%` }}
                              title="Browser Pixel"
                            />
                            <div
                              className="bg-purple-600 h-full"
                              style={{ width: `${row.serverPct}%` }}
                              title="Conversions API"
                            />
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-medium">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#70C5F7]" />
                            <span>{row.browserPct}% browser</span>
                            <span className="text-slate-300">·</span>
                            <span className="h-1.5 w-1.5 rounded-full bg-purple-600" />
                            <span>{row.serverPct}% server</span>
                          </div>
                        </div>
                      </td>

                      {/* 5. Event Match Quality */}
                      <td className="py-3.5 px-4">
                        {row.emqScore !== null ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className={`font-bold text-xs px-2.5 py-0.5 rounded border ${
                                row.emqScore >= 7.0
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-blue-50 text-blue-700 border-blue-200"
                              }`}
                            >
                              {row.emq}
                            </span>
                            <span className="text-[10px] text-slate-500 font-medium hidden sm:inline">
                              {row.emqQuality}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 font-medium">
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                            <span>No score</span>
                          </span>
                        )}
                      </td>

                      {/* 6. Count: your store, plus Meta's own figure when it can be read */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-bold text-slate-900 text-xs tabular-nums">{formattedTotal}</div>
                        {metaCountsReady && row.name !== "TestEvent" && (
                          <div
                            className="text-[11px] text-blue-700 tabular-nums"
                            title={row.metaReported === null ? row.metaNote : "Meta's own count for the same window"}
                          >
                            Meta: {formatMetaReported(row.name, row.metaReported)}
                          </div>
                        )}
                      </td>

                      {/* 7. Last Received */}
                      <td className="py-3.5 px-4">
                        <div className="text-slate-700 text-xs font-medium whitespace-nowrap">
                          {row.lastReceived}
                        </div>
                      </td>

                      {/* 8. Details Button */}
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenEventDrawer(row);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50 text-xs font-semibold text-slate-700 hover:text-blue-700 transition cursor-pointer"
                          aria-label={`Open ${row.displayName} details`}
                        >
                          <span>Details</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>

                    {/* IN-PLACE EXPANDABLE VIEW */}
                    {isExpanded && (() => {
                      const recentEvent = events.find(
                        (e) =>
                          e.name.toLowerCase() === row.name.toLowerCase() ||
                          e.name.toLowerCase() === row.id.toLowerCase()
                      );
                      return (
                        <tr className="bg-slate-50/80 border-y-2 border-blue-200/90 animate-in fade-in-0 duration-150">
                          <td colSpan={8} className="p-0">
                            <div className="p-5 sm:p-6 space-y-4 bg-gradient-to-b from-blue-50/50 via-white to-slate-50/60 shadow-inner">
                              {/* Drawer Top Bar */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                                      {row.displayName}
                                    </h3>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                                      Step {row.funnelStep}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                                    {row.description}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenEventDrawer(row)}
                                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition cursor-pointer shadow-2xs flex items-center gap-1.5"
                                  >
                                    <span>Open full details</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* 3 Verification Cards */}
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {/* Card 1: EMQ Coverage */}
                                <div className="p-3.5 bg-white rounded-xl border border-slate-200/90 shadow-2xs space-y-2">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Customer details sent
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {row.parametersList.map((p) => (
                                      <span
                                        key={p}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] border border-slate-200"
                                      >
                                        {p}
                                      </span>
                                    ))}
                                  </div>
                                </div>

                                {/* Card 2: Counted once? Based on who sends this event */}
                                <div className="p-3.5 bg-white rounded-xl border border-slate-200/90 shadow-2xs space-y-1">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Counted once
                                  </div>
                                  <div className="flex items-center gap-2 text-slate-900 font-bold text-xs">
                                    {row.browserPct > 0 && row.serverPct > 0 && (
                                      <CheckCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                                    )}
                                    <span>
                                      {row.browserPct > 0 && row.serverPct > 0
                                        ? "Paired by event_id"
                                        : row.browserPct > 0 || row.serverPct > 0
                                          ? "Only one channel sends it"
                                          : "Nothing received yet"}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 leading-relaxed">
                                    {row.browserPct > 0 && row.serverPct > 0
                                      ? "Browser and server send the same event_id, so Meta keeps one copy."
                                      : row.browserPct > 0 || row.serverPct > 0
                                        ? "There is no second copy to pair, so nothing is counted twice."
                                        : "This event has not been recorded in the last 28 days."}
                                  </div>
                                </div>

                                {/* Card 3: Meta Delivery Route */}
                                <div className="p-3.5 bg-white rounded-xl border border-slate-200/90 shadow-2xs space-y-2">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Sent by
                                  </div>
                                  <div className="text-xs font-bold text-slate-900">
                                    {row.serverPct === 100
                                      ? "Server only (Conversions API)"
                                      : row.browserPct === 100
                                        ? "Browser only (Meta Pixel)"
                                        : row.browserPct === 0 && row.serverPct === 0
                                          ? "Not received yet"
                                          : "Browser and server"}
                                  </div>
                                  <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                                    <span>{row.browserPct}% browser / {row.serverPct}% server</span>
                                    <span>{row.lastReceived}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Latest recorded event, if one is in the recent log */}
                              {recentEvent ? (
                                <div className="p-3.5 bg-slate-900 rounded-xl text-slate-100 space-y-2">
                                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                                    <div className="flex items-center gap-2">
                                      <FileJson className="h-3.5 w-3.5 text-blue-400" />
                                      <span className="text-[11px] font-mono text-slate-300 font-semibold">
                                        Latest {row.name} ({recentEvent.source} · {new Date(recentEvent.timestamp).toLocaleString()})
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onCopyPayload(row.id, JSON.stringify(recentEvent, null, 2));
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-mono transition cursor-pointer"
                                    >
                                      {copiedPayloadId === row.id ? (
                                        <>
                                          <Check className="h-3 w-3 text-emerald-400" />
                                          <span className="text-emerald-400">Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="h-3 w-3" />
                                          <span>Copy JSON</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <pre className="text-[11px] font-mono text-emerald-400 overflow-x-auto p-2 bg-slate-950/80 rounded-lg max-h-52 leading-relaxed">
                                    {JSON.stringify(recentEvent, null, 2)}
                                  </pre>
                                </div>
                              ) : (
                                <div className="p-3.5 rounded-xl border border-dashed border-slate-200 bg-white text-xs text-slate-500">
                                  No recent {row.name} event in the log to show. Use the Test events tab to send one.
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })()}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
