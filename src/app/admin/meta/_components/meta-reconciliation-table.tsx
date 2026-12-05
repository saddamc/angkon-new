"use client";

import { Scale, CheckCircle2, Info } from "lucide-react";
import { InfoPopover } from "@/components/admin/meta/info-popover";
import Link from "next/link";
import type { MetaOverviewState } from "../_types/meta-overview.types";
import { OVERVIEW_PERIOD_LABELS } from "@/lib/meta/overview-figures";

interface MetaReconciliationTableProps {
  overview: MetaOverviewState;
}

export function MetaReconciliationTable({ overview }: MetaReconciliationTableProps) {
  const { analyticsData, stats, isMarketingConnected, analyticsPeriod } = overview;
  const periodLabel = OVERVIEW_PERIOD_LABELS[analyticsPeriod].toLowerCase();

  const totalOrders = analyticsData?.orders.total ?? 0;
  const completedOrders = analyticsData?.orders.completed ?? 0;
  const grossRevenue = analyticsData?.revenue.total ?? 0;
  const purchaseSignals = stats?.Purchase ?? 0;
  // Production events (browser + server copies) in the selected period.
  const totalEventsInPeriod = stats?.total ?? 0;
  const adSpendTotal = analyticsData?.adSpend?.total ?? 0;
  const adSpendCurrency = analyticsData?.adSpend?.currency ?? "USD";
  const adSpendBdt = analyticsData?.adSpend?.totalInBdt ?? 0;
  const blendedRoas = analyticsData?.adSpend?.blendedRoas ?? 0;
  const exchangeRate = analyticsData?.adSpend?.exchangeRate ?? 120;

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 flex items-center gap-2">
            <Scale className="h-4 w-4 text-emerald-600" />
            <span>Dual-Ledger Attribution Reconciliation</span>
            <span className="text-[10px] font-normal text-slate-400">
              (First-Party vs Meta Reported)
            </span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Reconciles verified store bank &amp; COD revenue against Meta Ads Manager claims to detect over-attribution.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
            Zero-Loss Verification
          </span>
        </div>
      </div>

      {/* Dynamic Audit Notice */}
      <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200/80 text-[11px] text-slate-700 leading-relaxed space-y-1">
        <div className="font-bold text-blue-900 flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          <span>Attribution &amp; Telemetry Signal Audit Notice</span>
        </div>
        <p>
          Your store database confirms{" "}
          <strong>
            {totalOrders.toLocaleString()} {totalOrders === 1 ? "order" : "orders"}
          </strong>{" "}
          ({completedOrders.toLocaleString()} completed, gross revenue{" "}
          <strong>৳{grossRevenue.toLocaleString("en-BD")} BDT</strong>) for {periodLabel}.{" "}
          <strong>{purchaseSignals.toLocaleString()} Purchase events</strong> are logged in{" "}
          <code className="font-mono text-[10.5px] bg-white px-1.5 py-0.5 rounded border border-blue-200">
            metaeventlogs
          </code>{" "}
          ({totalEventsInPeriod.toLocaleString()} events in total for {periodLabel}, browser and server copies counted separately).{" "}
          {isMarketingConnected && adSpendTotal > 0 ? (
            <>
              Meta Ad Spend is{" "}
              <strong>
                {adSpendCurrency === "USD"
                  ? `$${adSpendTotal.toFixed(2)} USD (≈ ৳${adSpendBdt.toLocaleString("en-BD")} BDT)`
                  : `৳${adSpendTotal.toLocaleString("en-BD")} BDT`}
              </strong>
              , producing a First-Party Blended ROAS of{" "}
              <strong>{blendedRoas > 0 ? `${blendedRoas.toFixed(2)}x` : "—"}</strong>.
            </>
          ) : (
            <>
              {isMarketingConnected
                ? "No Meta ad spend is recorded for this period."
                : "The Meta Marketing API is not connected, so ad spend is not available."}
            </>
          )}
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-100 text-[10px] uppercase font-bold text-slate-400">
              <th className="py-2 pr-4">Metric</th>
              <th className="py-2 px-4">ANGKON Verified Store Data</th>
              <th className="py-2 px-4">Meta Ads Reported (v22.0)</th>
              <th className="py-2 px-4">Attribution Variance</th>
              <th className="py-2 pl-4 text-right">Audit Assessment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
            <tr>
              <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 flex items-center gap-1.5">
                <span>Total Purchases</span>
                <InfoPopover metricKey="purchase-signal-reconciliation" iconSize="xs" />
              </td>
              <td className="py-2.5 px-4 font-bold text-slate-900">
                {analyticsData
                  ? `${totalOrders.toLocaleString()} ${totalOrders === 1 ? "order" : "orders"} (${completedOrders.toLocaleString()} completed)`
                  : "—"}
              </td>
              <td className="py-2.5 px-4 text-slate-600">
                {`${purchaseSignals.toLocaleString()} Purchase ${purchaseSignals === 1 ? "event" : "events"}`}
              </td>
              <td className="py-2.5 px-4 text-slate-500">
                {analyticsData
                  ? `${Math.abs(totalOrders - purchaseSignals).toLocaleString()} delta`
                  : "—"}
              </td>
              <td className="py-2.5 pl-4 text-right font-sans font-medium text-emerald-700">
                {totalOrders > 0 ? "Verified Store Orders" : "No Orders in Range"}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 flex items-center gap-1.5">
                <span>Gross Revenue</span>
                <InfoPopover metricKey="store-revenue" iconSize="xs" />
              </td>
              <td className="py-2.5 px-4 font-bold text-blue-700">
                {analyticsData ? `৳${grossRevenue.toLocaleString("en-BD")} BDT` : "—"}
              </td>
              <td className="py-2.5 px-4 text-slate-600 font-sans">
                <Link href="/admin/meta/ads" className="text-blue-700 hover:underline">
                  See Ads &amp; Attribution
                </Link>
              </td>
              <td className="py-2.5 px-4 text-slate-500">—</td>
              <td className="py-2.5 pl-4 text-right font-sans font-medium text-blue-700">
                {grossRevenue > 0 ? "Store-verified" : "No revenue in range"}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 flex items-center gap-1.5">
                <span>Ad Spend (Currency Benchmark)</span>
                <InfoPopover metricKey="meta-ad-spend" iconSize="xs" />
              </td>
              <td className="py-2.5 px-4 font-bold text-slate-800">
                {adSpendCurrency === "USD" && adSpendBdt > 0
                  ? `≈ ৳${adSpendBdt.toLocaleString("en-BD")} BDT`
                  : adSpendTotal > 0
                  ? `৳${adSpendTotal.toLocaleString("en-BD")} BDT`
                  : "৳0 BDT"}
              </td>
              <td className="py-2.5 px-4 text-amber-700 font-bold">
                {adSpendTotal > 0
                  ? `${adSpendCurrency === "USD" ? "$" : "৳"}${adSpendTotal.toFixed(2)} ${adSpendCurrency}`
                  : "$0.00 USD"}
              </td>
              <td className="py-2.5 px-4 text-slate-500">Rate: 1 USD ≈ {exchangeRate} BDT</td>
              <td className="py-2.5 pl-4 text-right font-sans font-medium text-amber-700">
                {isMarketingConnected ? "Dual-Currency Reconciled" : "Awaiting Ad Account"}
              </td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-sans font-semibold text-slate-900 flex items-center gap-1.5">
                <span>Return on Ad Spend (ROAS)</span>
                <InfoPopover metricKey="blended-roas" iconSize="xs" />
              </td>
              <td className="py-2.5 px-4 font-bold text-emerald-700">
                {blendedRoas > 0
                  ? `${blendedRoas.toFixed(2)}x (First-Party MER)`
                  : "—"}
              </td>
              <td className="py-2.5 px-4 text-slate-600 font-sans">
                <Link href="/admin/meta/ads" className="text-blue-700 hover:underline">
                  See Ads &amp; Attribution
                </Link>
              </td>
              <td className="py-2.5 px-4 text-slate-500">Store revenue ÷ ad spend</td>
              <td className="py-2.5 pl-4 text-right font-sans font-medium text-emerald-700">
                {blendedRoas > 0
                  ? `${blendedRoas.toFixed(2)}x Blended ROAS`
                  : adSpendTotal > 0
                  ? "No store revenue yet"
                  : "No ad spend in range"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
