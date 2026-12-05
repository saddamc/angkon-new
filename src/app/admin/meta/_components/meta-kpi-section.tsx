"use client";

import { BarChart2, TrendingUp } from "lucide-react";
import { MetricToggleCard } from "@/components/admin/meta/metric-toggle-card";
import { PerformanceChart } from "@/components/admin/meta/performance-chart";
import type { AnalyticsPeriod, MetaOverviewState } from "../_types/meta-overview.types";

interface MetaKpiSectionProps {
  overview: MetaOverviewState;
}

export function MetaKpiSection({ overview }: MetaKpiSectionProps) {
  const {
    analyticsPeriod,
    setAnalyticsPeriod,
    activeMetrics,
    handleToggleMetric,
    totalCapturedEvents,
    analyticsData,
    analyticsLoading,
    analyticsError,
    retryAnalytics,
    timeseries,
  } = overview;

  return (
    <div className="space-y-4">
      {/* Period selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <BarChart2 className="h-4 w-4 text-emerald-600" />
            <span>Key numbers</span>
            <span className="text-xs font-normal text-slate-500">(tick a card to show it on the chart)</span>
          </h2>
        </div>
        <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {(["today", "7d", "30d", "month", "year"] as const).map((p: AnalyticsPeriod) => (
            <button
              key={p}
              type="button"
              onClick={() => setAnalyticsPeriod(p)}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition cursor-pointer ${
                analyticsPeriod === p
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {p === "today"
                ? "Today"
                : p === "7d"
                ? "7 Days"
                : p === "30d"
                ? "30 Days"
                : p === "month"
                ? "This Month"
                : "This Year"}
            </button>
          ))}
        </div>
      </div>

      {/* Google Search Console & Meta-Style Togglable Performance Cards */}
      {analyticsError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
          <span>{analyticsError}</span>
          <button
            type="button"
            onClick={() => void retryAnalytics()}
            className="shrink-0 rounded-lg bg-amber-100 hover:bg-amber-200 px-2.5 py-1 font-bold text-amber-900 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
        {/* Card 1: Meta Events Telemetry (Sky Blue - Exact Meta Events Manager #70C5F7) */}
        <MetricToggleCard
          id="events"
          label="Tracked Events"
          value={analyticsLoading && !analyticsData ? "Loading…" : totalCapturedEvents.toLocaleString()}
          subValue="Browser + server, sent to Meta"
          checked={activeMetrics.events}
          onToggle={handleToggleMetric}
          color="sky"
          metricKey="telemetry-events"
        />

        {/* Card 2: Revenue (Blue) */}
        <MetricToggleCard
          id="revenue"
          label="Store Revenue"
          value={
            analyticsData
              ? `৳${analyticsData.revenue.total.toLocaleString("en-BD")}`
              : analyticsLoading
              ? "Loading…"
              : "Unavailable"
          }
          subValue={
            analyticsData
              ? `Paid: ৳${analyticsData.revenue.paid.toLocaleString("en-BD")}`
              : analyticsLoading
              ? "Fetching store revenue"
              : "Click Retry to load"
          }
          checked={activeMetrics.revenue}
          onToggle={handleToggleMetric}
          color="blue"
          metricKey="store-revenue"
        />

        {/* Card 3: Orders (Purple) */}
        <MetricToggleCard
          id="orders"
          label="Store Orders"
          value={
            analyticsData
              ? analyticsData.orders.total
              : analyticsLoading
              ? "Loading…"
              : "—"
          }
          subValue={
            analyticsData
              ? `${analyticsData.orders.completed} completed · AOV ৳${Math.round(analyticsData.revenue.aov).toLocaleString("en-BD")}`
              : undefined
          }
          checked={activeMetrics.orders}
          onToggle={handleToggleMetric}
          color="purple"
          metricKey="orders-completed"
        />

        {/* Card 4: Ad Spend (Amber) */}
        <MetricToggleCard
          id="spend"
          label="Ad Spend"
          value={
            analyticsData?.adSpend
              ? analyticsData.adSpend.total > 0
                ? analyticsData.adSpend.currency === "USD"
                  ? `$${analyticsData.adSpend.total.toFixed(2)} USD`
                  : `৳${analyticsData.adSpend.total.toLocaleString("en-BD")}`
                : analyticsData.adSpend.currency === "USD"
                ? "$0.00"
                : "৳0.00"
              : analyticsLoading
              ? "Loading…"
              : "—"
          }
          subValue={
            analyticsData?.adSpend?.currency === "USD" && (analyticsData.adSpend.totalInBdt ?? 0) > 0
              ? `≈ ৳${analyticsData.adSpend.totalInBdt?.toLocaleString()} BDT · ${analyticsData.adSpend.clicks.toLocaleString()} clicks`
              : analyticsData?.adSpend
              ? `${analyticsData.adSpend.clicks.toLocaleString()} clicks · ${analyticsData.adSpend.impressions.toLocaleString()} views`
              : analyticsLoading
              ? "Fetching ad spend"
              : "No ad spend in this period"
          }
          checked={activeMetrics.spend}
          onToggle={handleToggleMetric}
          color="amber"
          metricKey="meta-ad-spend"
        />

        {/* Card 5: Ad Clicks & Blended ROAS (Indigo) */}
        <MetricToggleCard
          id="clicks"
          label="Ad Clicks"
          value={
            analyticsData?.adSpend
              ? analyticsData.adSpend.clicks.toLocaleString()
              : analyticsLoading
              ? "Loading…"
              : "0"
          }
          subValue={
            analyticsData?.adSpend && analyticsData.adSpend.blendedRoas > 0
              ? `Return on ad spend: ${analyticsData.adSpend.blendedRoas}x`
              : "Return on ad spend: — (no store sales)"
          }
          checked={activeMetrics.clicks}
          onToggle={handleToggleMetric}
          color="indigo"
          metricKey="blended-roas"
        />
      </div>

      {/* Synchronized Performance Chart */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <div className="text-xs font-bold text-slate-700 flex items-center gap-2">
            <TrendingUp className="h-3.5 w-3.5 text-blue-600" />
            <span>
              Performance Trend —{" "}
              {analyticsPeriod === "today"
                ? "Today (Last 24 Hours)"
                : analyticsPeriod === "7d"
                ? "Last 7 Days"
                : analyticsPeriod === "30d"
                ? "Last 30 Days"
                : analyticsPeriod === "month"
                ? "This Month (Month-to-Date)"
                : "This Year (Year-to-Date)"}
            </span>
            {analyticsPeriod === "month" && (
              <span className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Month-to-date
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            Hover over the chart to see each day
          </div>
        </div>
        <PerformanceChart
          data={timeseries}
          activeMetrics={activeMetrics}
          spendCurrency={analyticsData?.adSpend?.currency || "USD"}
          spendCurrencySymbol={analyticsData?.adSpend?.currencySymbol || "$"}
          spendToBdtRate={analyticsData?.adSpend?.exchangeRate}
        />
      </div>
    </div>
  );
}
