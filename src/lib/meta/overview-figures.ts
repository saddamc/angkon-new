/**
 * Client-safe helpers for the admin Meta Overview. No database, no secrets.
 */

export type OverviewPeriod = "today" | "7d" | "30d" | "month" | "year";

/** The label shown wherever the Overview describes its selected window. */
export const OVERVIEW_PERIOD_LABELS: Record<OverviewPeriod, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  year: "This year",
};

/**
 * Value used to draw ad spend on the performance chart.
 *
 * Store revenue is in BDT. When spend is billed in USD and drawn on the same
 * axis as revenue, it is converted to BDT so both lines use one unit. When
 * spend is the only money series, it keeps its own currency.
 */
export function plottedSpend(
  spend: number,
  options: { currency: string; bdtPerUnit?: number; sharesAxisWithRevenue: boolean }
): number {
  const value = Number.isFinite(spend) ? spend : 0;
  if (!options.sharesAxisWithRevenue || options.currency === "BDT") return value;
  const rate = options.bdtPerUnit;
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? value * rate : value;
}

/** Currency symbol for the chart's money axis. */
export function moneyAxisSymbol(options: {
  revenueShown: boolean;
  spendShown: boolean;
  spendCurrency: string;
}): string {
  if (!options.revenueShown && options.spendShown && options.spendCurrency === "USD") return "$";
  return "৳";
}
