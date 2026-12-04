import { isTransientDatabaseError } from "@/server/db/mongodb-dns";

/**
 * In-memory ring buffer of recent server and background errors, adapted from ShaplaTrade's
 * observability module (`server/src/common/observability/error-buffer.ts`).
 *
 * Uses `globalThis` so all Next.js route bundles in the same Node process share one buffer.
 * Resets on process restart.
 */

export type ErrorSeverity = "INFO" | "WARNING" | "ERROR" | "CRITICAL";

const SEVERITY_RANK: Record<ErrorSeverity, number> = {
  INFO: 0,
  WARNING: 1,
  ERROR: 2,
  CRITICAL: 3,
};

export interface RecentErrorEntry {
  timestamp: string;
  method: string;
  url: string;
  statusCode: number;
  message: string;
  code?: string;
  requestId?: string;
  stack?: string;
  severity: ErrorSeverity;
}

const MAX_ENTRIES = 200;

/**
 * Receives every ERROR or CRITICAL entry, with the original error when the
 * caller had one. `src/server/observability/error-reporter.ts` installs one
 * that forwards to Sentry when SENTRY_DSN is set. This module never imports
 * Sentry itself, so edge code that records errors stays light.
 */
export type ErrorSink = (entry: RecentErrorEntry, error?: unknown) => void;

declare global {
  var __angkonErrorBuffer: RecentErrorEntry[] | undefined;
  var __angkonErrorSink: ErrorSink | undefined;
}

export function setErrorSink(sink: ErrorSink | undefined): void {
  globalThis.__angkonErrorSink = sink;
}

function getBuffer(): RecentErrorEntry[] {
  if (!globalThis.__angkonErrorBuffer) {
    globalThis.__angkonErrorBuffer = [];
  }
  return globalThis.__angkonErrorBuffer;
}

/**
 * Classifies an error status into a severity bucket so expected 404s don't
 * masquerade as server outages, while DB/infrastructure failures are CRITICAL.
 */
export function classifySeverity(statusCode: number, isInfraFailure = false): ErrorSeverity {
  if (isInfraFailure) return "CRITICAL";
  if (statusCode === 404) return "INFO";
  if (statusCode >= 400 && statusCode < 500) return "WARNING";
  if (statusCode >= 500) return "ERROR";
  return "INFO";
}

/**
 * Identifies infrastructure/database failures (Mongo timeouts, SRV DNS errors, missing URI).
 */
export function isInfrastructureError(error: unknown): boolean {
  if (isTransientDatabaseError(error)) return true;
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; message?: unknown };
  const name = typeof err.name === "string" ? err.name : "";
  const message = typeof err.message === "string" ? err.message : "";
  return (
    name === "MongoServerSelectionError" ||
    name === "MongoNetworkError" ||
    name === "MongooseServerSelectionError" ||
    /Missing database configuration|Conflicting database connection strings|MongoNotConnectedError/i.test(
      message
    )
  );
}

export function recordError(entry: RecentErrorEntry, error?: unknown): void {
  const buf = getBuffer();
  buf.push(entry);
  if (buf.length > MAX_ENTRIES) {
    buf.splice(0, buf.length - MAX_ENTRIES);
  }
  const sink = globalThis.__angkonErrorSink;
  if (sink && SEVERITY_RANK[entry.severity] >= SEVERITY_RANK.ERROR) {
    try {
      sink(entry, error);
    } catch {
      // Reporting must never break the request that failed.
    }
  }
}

/**
 * Captures errors from background workers/cron passes that have no HTTP request lifecycle.
 */
export function recordBackgroundError(
  source: string,
  err: unknown,
  severity?: ErrorSeverity,
  code?: string
): void {
  const infra = isInfrastructureError(err);
  recordError({
    timestamp: new Date().toISOString(),
    method: "JOB",
    url: source,
    statusCode: infra ? 503 : 500,
    message: err instanceof Error ? err.message : String(err),
    code,
    stack: err instanceof Error ? err.stack : undefined,
    severity: severity ?? (infra ? "CRITICAL" : "ERROR"),
  }, err);
}

export function getRecentErrors(
  opts: { includeStack?: boolean; limit?: number; minSeverity?: ErrorSeverity } = {}
): RecentErrorEntry[] {
  const { includeStack = false, limit = MAX_ENTRIES, minSeverity } = opts;
  const minRank = minSeverity ? SEVERITY_RANK[minSeverity] : 0;
  const filtered = getBuffer().filter((entry) => SEVERITY_RANK[entry.severity] >= minRank);
  const slice = filtered.slice(-Math.max(1, limit)).reverse();
  if (includeStack) return slice;
  return slice.map(({ stack: _stack, ...rest }) => rest);
}

export function countErrorsSince(since: Date, minSeverity?: ErrorSeverity): number {
  const minRank = minSeverity ? SEVERITY_RANK[minSeverity] : 0;
  const sinceMs = since.getTime();
  return getBuffer().filter(
    (e) => new Date(e.timestamp).getTime() >= sinceMs && SEVERITY_RANK[e.severity] >= minRank
  ).length;
}

export function clearErrorBuffer(): void {
  globalThis.__angkonErrorBuffer = [];
}
