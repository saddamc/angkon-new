/**
 * Daily ad spend import.
 *
 * The Meta Overview and Ads pages read ad spend from the MetaAdReport collection.
 * Before this step existed, rows were written only when an admin pressed
 * "Sync Insights", so the Overview showed 0 spend whenever nobody had pressed it.
 * The daily Meta sync (`executeMetaSync` with syncType "all") now calls
 * `runDailyAdSpendImport`, which re-imports the last DAILY_AD_IMPORT_DAYS days at
 * campaign level. Rows are upserted by a unique key, so running it again never
 * double-counts, and recent days that Meta revises are refreshed.
 *
 * Read-only towards Meta: it only calls the Insights API.
 */
import type { IMetaAdImportJob } from "@/models/MetaAdImportJob";

/** Days re-imported each run, today included. Matches the Overview's 30-day view. */
export const DAILY_AD_IMPORT_DAYS = 30;

export type DailyAdImportStatus =
  | "imported"
  | "skipped_unconfigured"
  | "skipped_rate_limited"
  | "paused_rate_limit"
  | "failed";

export interface DailyAdImportResult {
  status: DailyAdImportStatus;
  since?: string;
  until?: string;
  jobId?: string;
  records?: number;
  spend?: number;
  error?: string;
  at: string;
}

export interface DailyAdImportSettings {
  adAccountId?: string;
  accessToken?: string;
  rateLimitRegainAccessAt?: string | null;
}

type RunImport = (options: {
  since: string;
  until: string;
  level: "campaign";
  tenantId: string;
}) => Promise<Pick<IMetaAdImportJob, "jobId" | "status" | "totalRecords" | "totalSpend" | "errorMessage">>;

function utcDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** First and last day (UTC, YYYY-MM-DD) of the window ending on `now`. */
export function dailyAdImportRange(now: Date, days: number = DAILY_AD_IMPORT_DAYS) {
  const since = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  return { since: utcDate(since), until: utcDate(now) };
}

/**
 * Imports recent campaign-level ad spend. Never throws: the outcome is returned
 * so the daily sync can record it without failing its other steps.
 */
export async function runDailyAdSpendImport(options: {
  tenantId: string;
  settings: DailyAdImportSettings | null;
  runImport: RunImport;
  now?: Date;
}): Promise<DailyAdImportResult> {
  const now = options.now ?? new Date();
  const at = now.toISOString();
  const settings = options.settings;

  if (!settings?.adAccountId?.trim() || !settings.accessToken?.trim()) {
    return { status: "skipped_unconfigured", at };
  }

  const regainAt = settings.rateLimitRegainAccessAt
    ? new Date(settings.rateLimitRegainAccessAt)
    : null;
  if (regainAt && !Number.isNaN(regainAt.getTime()) && regainAt > now) {
    return {
      status: "skipped_rate_limited",
      error: `Meta rate limit until ${regainAt.toISOString()}`,
      at,
    };
  }

  const { since, until } = dailyAdImportRange(now);

  try {
    const job = await options.runImport({
      since,
      until,
      level: "campaign",
      tenantId: options.tenantId,
    });

    if (job.status === "paused_rate_limit") {
      return {
        status: "paused_rate_limit",
        since,
        until,
        jobId: job.jobId,
        records: job.totalRecords,
        spend: job.totalSpend,
        error: job.errorMessage,
        at,
      };
    }

    return {
      status: "imported",
      since,
      until,
      jobId: job.jobId,
      records: job.totalRecords,
      spend: job.totalSpend,
      at,
    };
  } catch (error) {
    return {
      status: "failed",
      since,
      until,
      error: error instanceof Error ? error.message : "Ad spend import failed",
      at,
    };
  }
}
