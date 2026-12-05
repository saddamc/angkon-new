export type AnalyticsPeriod = "today" | "7d" | "30d" | "month" | "year";
export type ProductAnalyticsPeriod = AnalyticsPeriod | "all";

export const INVALID_ANALYTICS_ORDER_STATUSES = ["cancelled", "failed", "refunded", "trash"] as const;

export function toUTCDateString(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isInvalidAnalyticsOrderStatus(status: unknown): boolean {
  return typeof status === "string" && (INVALID_ANALYTICS_ORDER_STATUSES as readonly string[]).includes(status);
}

const PERIOD_LABELS: Record<AnalyticsPeriod, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  year: "This year",
};

export function normalizeAnalyticsPeriod(raw: string | null | undefined): AnalyticsPeriod {
  if (raw === "today" || raw === "7d" || raw === "30d" || raw === "month" || raw === "year") {
    return raw;
  }
  return "30d";
}

export function normalizeProductAnalyticsPeriod(raw: string | null | undefined): ProductAnalyticsPeriod {
  const lower = (raw || "30d").toLowerCase();
  if (lower === "all") return "all";
  return normalizeAnalyticsPeriod(lower);
}

export function getAnalyticsPeriodRange(
  period: AnalyticsPeriod,
  now: Date = new Date()
): { start: Date; label: string } {
  let start: Date;
  switch (period) {
    case "today": {
      start = new Date(now);
      start.setUTCHours(0, 0, 0, 0);
      break;
    }
    case "7d": {
      start = new Date(now);
      start.setUTCDate(start.getUTCDate() - 7);
      start.setUTCHours(0, 0, 0, 0);
      break;
    }
    case "month": {
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      break;
    }
    case "year": {
      start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
      break;
    }
    case "30d":
    default: {
      start = new Date(now);
      start.setUTCDate(start.getUTCDate() - 30);
      start.setUTCHours(0, 0, 0, 0);
      break;
    }
  }
  return { start, label: PERIOD_LABELS[period] };
}

/**
 * Resolves a telemetry/pixel event lookback start `Date` from `period` (`today`, `7d`, `28d`, `month`, `year`)
 * or fallback numeric `days`.
 */
export function resolveTelemetrySinceDate(
  rawPeriod: string | undefined,
  daysParam?: number,
  now: Date = new Date()
): Date | undefined {
  const period = (rawPeriod || "").toLowerCase();
  if (period === "today") {
    return new Date(now.getTime() - 24 * 3_600_000);
  }
  if (period === "7d") {
    return getAnalyticsPeriodRange("7d", now).start;
  }
  if (period === "30d") {
    // Same window as the store analytics, so the Overview's event counts and
    // revenue cover identical days.
    return getAnalyticsPeriodRange("30d", now).start;
  }
  if (period === "28d") {
    const since = new Date(now);
    since.setUTCDate(since.getUTCDate() - 28);
    since.setUTCHours(0, 0, 0, 0);
    return since;
  }
  if (period === "month") {
    return getAnalyticsPeriodRange("month", now).start;
  }
  if (period === "year") {
    return getAnalyticsPeriodRange("year", now).start;
  }
  if (typeof daysParam === "number" && Number.isFinite(daysParam) && daysParam > 0) {
    return new Date(now.getTime() - Math.min(daysParam, 365) * 86_400_000);
  }
  return undefined;
}

/**
 * Resolves numeric lookback days for Meta Ads/Pixel Insights APIs (`today`, `7d`, `28d`, `month`, `year`).
 */
export function resolveTelemetryDays(
  rawPeriod: string | undefined,
  daysParam?: number,
  defaultDays = 28,
  maxDays = 90
): number {
  const period = (rawPeriod || "").toLowerCase();
  if (period === "today") return 1;
  if (period === "7d") return 7;
  if (period === "28d") return 28;
  if (period === "month") return Math.max(1, new Date().getDate());
  if (period === "year") return 365;
  if (typeof daysParam === "number" && Number.isFinite(daysParam) && daysParam > 0) {
    return Math.min(daysParam, maxDays);
  }
  return defaultDays;
}
