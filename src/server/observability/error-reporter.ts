import * as Sentry from "@sentry/nextjs";
import type { ErrorEvent } from "@sentry/nextjs";
import { getServerConfig } from "@/server/env/config";
import { setErrorSink, type RecentErrorEntry } from "@/server/observability/error-buffer";

/**
 * Server error reporting to Sentry (audit: monitoring).
 *
 * Off unless SENTRY_DSN is set. When on, every ERROR or CRITICAL entry the
 * error buffer records (mapped 5xx responses, background job failures and
 * the payment failure paths) and every uncaught request error from
 * `onRequestError` is sent. Events never carry cookies, headers, request
 * bodies, query strings or user details, and keys that look like secrets are
 * replaced with "[redacted]". Browser errors are not reported: there is no
 * client SDK, so the CSP and the client bundle are unchanged.
 */

const SECRET_KEY = /secret|token|password|passwd|authorization|cookie|api[-_]?key|dsn|signature|val_id|store_passwd/i;
const REDACTED = "[redacted]";

declare global {
  var __angkonErrorReporting: boolean | undefined;
}

export function isErrorReportingEnabled(): boolean {
  return globalThis.__angkonErrorReporting === true;
}

/** Removes the query string and fragment: tokens travel there. */
export function stripQuery(url: string | undefined): string | undefined {
  if (!url) return url;
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** Replaces values under secret-looking keys, to any depth. */
export function redactSecrets<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? REDACTED : redactSecrets(v, depth + 1);
  }
  return out as T;
}

/** `beforeSend`: keeps the method and path of a request, nothing else from it. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    event.request = {
      method: event.request.method,
      url: stripQuery(event.request.url),
    };
  }
  delete event.user;
  if (event.extra) event.extra = redactSecrets(event.extra);
  if (event.contexts) event.contexts = redactSecrets(event.contexts);
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => {
      if (!b.data) return b;
      const data = redactSecrets(b.data);
      if (typeof data.url === "string") data.url = stripQuery(data.url);
      return { ...b, data };
    });
  }
  return event;
}

/** What the error buffer's sink sends for one entry. */
export function entryToCapture(entry: RecentErrorEntry, error?: unknown) {
  let exception: unknown = error;
  if (!(exception instanceof Error)) {
    exception = new Error(entry.message);
    if (entry.stack) (exception as Error).stack = entry.stack;
  }
  return {
    exception,
    context: {
      level: entry.severity === "CRITICAL" ? ("fatal" as const) : ("error" as const),
      tags: {
        source: entry.method === "JOB" ? "job" : "api",
        status: String(entry.statusCode),
        ...(entry.code ? { code: entry.code } : {}),
      },
      extra: {
        method: entry.method,
        path: stripQuery(entry.url),
        ...(entry.requestId ? { requestId: entry.requestId } : {}),
      },
    },
  };
}

/**
 * Starts Sentry when SENTRY_DSN is set and connects the error buffer to it.
 * Called once from `instrumentation.ts` in the Node.js runtime. The DSN is
 * never logged.
 */
export function initErrorReporting(): boolean {
  if (isErrorReportingEnabled()) return true;
  const { sentryDsn, sentryEnvironment } = getServerConfig().observability;
  if (!sentryDsn) return false;

  Sentry.init({
    dsn: sentryDsn,
    environment: sentryEnvironment,
    // Collect nothing about users or requests; beforeSend removes the rest.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
  });

  setErrorSink((entry, error) => {
    const { exception, context } = entryToCapture(entry, error);
    Sentry.captureException(exception, context);
  });
  globalThis.__angkonErrorReporting = true;
  console.info(`[observability] Sentry error reporting on (environment: ${sentryEnvironment}).`);
  return true;
}

/**
 * Reports a failure the caller handled itself (for example a payment route
 * that answers 500 with its own body). Does nothing when reporting is off.
 */
export function reportError(
  error: unknown,
  context: { area: string; action: string; extra?: Record<string, unknown> }
): void {
  if (!isErrorReportingEnabled()) return;
  try {
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
      level: "error",
      tags: { source: context.area, action: context.action },
      extra: redactSecrets(context.extra ?? {}),
    });
  } catch {
    // Reporting must never break the request that failed.
  }
}

/** `onRequestError` from instrumentation.ts: uncaught server errors. */
export function reportRequestError(
  ...args: Parameters<typeof Sentry.captureRequestError>
): void {
  if (!isErrorReportingEnabled()) return;
  try {
    const [error, request, context] = args;
    Sentry.captureRequestError(error, { ...request, path: stripQuery(request.path) ?? "", headers: {} }, context);
  } catch {
    // Reporting must never break the request that failed.
  }
}
