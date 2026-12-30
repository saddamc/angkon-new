import { NextResponse, type NextRequest } from "next/server";
import crypto from "crypto";
import { connectToDatabase } from "@/server/db/mongodb";
import { RateLimitBucket, type IRateLimitBucket } from "@/models/RateLimitBucket";
import { getJwtSecret } from "@/server/env";
import { getServerConfig } from "@/server/env/config";
import { securityLog } from "./security-log";
import { isInfrastructureError, recordError } from "@/server/observability/error-buffer";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetSeconds: number;
  windowStart: Date;
  expiresAt: Date;
  /** True when the store could not be reached and the caller chose fail-open. */
  degraded?: boolean;
}

export interface RateLimitOptions {
  /**
   * With `true`, a database failure denies the request instead of allowing it.
   * Use it for credential endpoints (login, register, OTP) where availability
   * is less important than blocking a brute-force window.
   *
   * The default is fail-open: a transient database error must never stop a
   * customer from paying.
   */
  failClosed?: boolean;
}

/** Keeps only the non-identifying prefix of a bucket key for logging. */
function keyScope(key: string): string {
  return key.split(":").slice(0, 2).join(":") || "unknown";
}

function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(
    error && typeof error === "object" && (error as { code?: number }).code === 11000
  );
}

/**
 * One atomic upsert. Two simultaneous first-requests for the same bucket can
 * race between "not found" and "insert"; MongoDB reports E11000 for the loser,
 * so a single retry re-reads/increments the winner's document.
 */
async function incrementBucket(
  bucketKey: string,
  windowStart: Date,
  expiresAt: Date
) {
  const run = () =>
    RateLimitBucket.findOneAndUpdate<IRateLimitBucket>(
      { key: bucketKey },
      {
        $inc: { count: 1 },
        $setOnInsert: { windowStart, expiresAt },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );

  try {
    return await run();
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    return run();
  }
}

/**
 * Derives a secure HMAC hash for client IPs to avoid storing raw PII
 * in MongoDB collections while preserving deterministic throttling.
 */
export function hashIp(ip: string): string {
  const normalized = (ip || "unknown").trim().toLowerCase();
  if (normalized === "unknown" || !normalized) return "unknown";
  try {
    const secret = getServerConfig().security.rateLimitHmacSecret || getJwtSecret();
    return crypto.createHmac("sha256", secret).update(normalized).digest("hex").slice(0, 16);
  } catch {
    return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
  }
}

import { clientIp as resolveCanonicalClientIp } from "./client-ip";
export { isValidIp } from "./client-ip";

/**
 * Resilient, canonical client IP extraction behind reverse proxies
 * (delegates to client-ip.ts canonical resolver).
 *
 * Trust model:
 * - `cf-connecting-ip` is only trusted when `TRUST_CLOUDFLARE_IP_HEADER`?.trim().toLowerCase() === "true"
 *   or when verified Cloudflare infrastructure headers are present.
 * - For non-Cloudflare domains, reverse-proxy chain reads the rightmost verified IP from `x-forwarded-for`.
 * - Set `TRUST_PROXY_HEADERS=false` when the app is reachable directly, so
 *   forwarded headers are ignored entirely.
 */
export function clientIp(request: NextRequest): string {
  return resolveCanonicalClientIp(request);
}

export const PROGRESSIVE_LOCKOUT_SECONDS = [2 * 60, 5 * 60, 15 * 60] as const;

export interface ProgressiveRateLimitOptions extends RateLimitOptions {
  /** Escalating lockout durations in seconds (defaults to 2m -> 5m -> 15m). */
  cooldownSteps?: readonly number[];
  /** How long strike escalation persists before resetting back to step 1 (default: 1 hour). */
  strikeDecaySeconds?: number;
}

export function resolveProgressiveCooldownSeconds(
  strikeCount: number,
  steps: readonly number[] = PROGRESSIVE_LOCKOUT_SECONDS
): number {
  const safeSteps = steps.length > 0 ? steps : PROGRESSIVE_LOCKOUT_SECONDS;
  const idx = Math.max(0, Math.min(safeSteps.length - 1, Math.floor(strikeCount) - 1));
  return safeSteps[idx];
}

export function formatWaitDuration(seconds: number): string {
  const safeSeconds = Math.max(1, Math.ceil(seconds));
  if (safeSeconds < 60) {
    return `${safeSeconds} second${safeSeconds === 1 ? "" : "s"}`;
  }
  const minutes = Math.ceil(safeSeconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

function buildDegradedRateLimitResult(
  scope: string,
  safeLimit: number,
  safeWindowSec: number,
  nowMs: number,
  windowStart: Date,
  windowEndMs: number,
  expiresAt: Date,
  failClosed?: boolean,
  storeError?: unknown
): RateLimitResult {
  const infra = isInfrastructureError(storeError);
  recordError({
    timestamp: new Date(nowMs).toISOString(),
    method: "RATE_LIMIT",
    url: scope,
    statusCode: failClosed ? 503 : 500,
    message:
      storeError instanceof Error
        ? storeError.message.slice(0, 200)
        : "Rate-limit store unavailable",
    code: failClosed ? "RATE_LIMIT_STORE_UNAVAILABLE" : "RATE_LIMIT_STORE_ERROR",
    stack: storeError instanceof Error ? storeError.stack : undefined,
    severity: infra || failClosed ? "CRITICAL" : "ERROR",
  });

  if (failClosed) {
    securityLog("rate_limit.degraded_fail_closed", { scope });
    return {
      allowed: false,
      count: safeLimit,
      limit: safeLimit,
      remaining: 0,
      retryAfterSeconds: safeWindowSec,
      resetSeconds: Math.ceil(windowEndMs / 1000),
      windowStart,
      expiresAt,
      degraded: true,
    };
  }

  return {
    allowed: true,
    count: 0,
    limit: safeLimit,
    remaining: safeLimit,
    retryAfterSeconds: 0,
    resetSeconds: Math.ceil((nowMs + safeWindowSec * 1000) / 1000),
    windowStart,
    expiresAt,
    degraded: true,
  };
}

/**
 * Calculates the estimated sliding-window request count using a weighted
 * approximation between the current window and the previous window.
 *
 * Prevents fixed-window boundary burst exploits (where an attacker sends
 * 100% of the limit at the end of window N and 100% at the start of window N+1).
 */
export function calculateSlidingWindowCount(
  currentCount: number,
  prevCount: number,
  nowMs: number,
  windowStartMs: number,
  windowSizeMs: number
): number {
  const timeElapsed = Math.max(0, nowMs - windowStartMs);
  const prevWeight = Math.max(0, Math.min(1, (windowSizeMs - timeElapsed) / windowSizeMs));
  return currentCount + Math.floor(prevCount * prevWeight);
}

/**
 * Atomic MongoDB-backed windowed rate limiter with sliding-window smoothing.
 *
 * - Atomic single-query counter increment (`$inc`) with an E11000 retry for
 *   simultaneous first requests.
 * - Concurrency-safe across serverless instances with no in-memory state.
 * - Sliding-window smoothing: weights the previous window's count by the
 *   overlapping fraction of the rolling window, defeating boundary burst attacks.
 * - Window enforcement is mathematical; the TTL index is cleanup only.
 * - Fail-open for purchase paths, opt-in fail-closed for credential endpoints.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const safeLimit = Math.max(1, limit);
  const safeWindowSec = Math.max(1, windowSeconds);
  const windowSizeMs = safeWindowSec * 1000;
  const nowMs = Date.now();

  // Mathematical window boundary
  const windowStartMs = Math.floor(nowMs / windowSizeMs) * windowSizeMs;
  const prevWindowStartMs = windowStartMs - windowSizeMs;
  const windowStart = new Date(windowStartMs);
  const windowEndMs = windowStartMs + windowSizeMs;

  // TTL cleanup time far enough in the future that the window has completed.
  // 2 full windows ensure the previous window is available for sliding calculation.
  // TTL is housekeeping only; it is never used to decide if a window is open.
  const expiresAt = new Date(windowStartMs + windowSizeMs * 2);

  const bucketKey = `${key}:${windowStartMs}`;
  const prevBucketKey = `${key}:${prevWindowStartMs}`;

  try {
    await connectToDatabase();

    // Concurrently increment the current bucket and inspect the previous bucket
    const [doc, prevDoc] = await Promise.all([
      incrementBucket(bucketKey, windowStart, expiresAt),
      RateLimitBucket.findOne({ key: prevBucketKey }, { count: 1 }).lean(),
    ]);

    const currentCount = doc?.count ?? 1;
    const prevCount = (prevDoc as { count?: number } | null)?.count ?? 0;

    // Weighted sliding-window counter calculation
    const effectiveCount = calculateSlidingWindowCount(
      currentCount,
      prevCount,
      nowMs,
      windowStartMs,
      windowSizeMs
    );

    const allowed = effectiveCount <= safeLimit;
    const remaining = Math.max(0, safeLimit - effectiveCount);
    const retryAfterSeconds = Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000));
    const resetSeconds = Math.ceil(windowEndMs / 1000);

    if (!allowed) {
      securityLog("rate_limit.blocked", {
        scope: keyScope(key),
        count: effectiveCount,
        limit: safeLimit,
        windowSeconds: safeWindowSec,
      });
    }

    return {
      allowed,
      count: effectiveCount,
      limit: safeLimit,
      remaining,
      retryAfterSeconds,
      resetSeconds,
      windowStart,
      expiresAt,
    };
  } catch (error) {
    // Payment/checkout paths fail open: an infrastructure glitch must not stop a
    // legitimate purchase. Credential endpoints pass `failClosed` so a database
    // outage cannot become a brute-force window.
    securityLog("rate_limit.store_error", {
      scope: keyScope(key),
      failClosed: Boolean(options.failClosed),
      message: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });

    return buildDegradedRateLimitResult(
      keyScope(key),
      safeLimit,
      safeWindowSec,
      nowMs,
      windowStart,
      windowEndMs,
      expiresAt,
      options.failClosed,
      error
    );
  }
}

/**
 * Rate limit with escalating lockout cooldowns (default: 2 min -> 5 min -> 15 min).
 *
 * - Users get `limit` allowed attempts per `windowSeconds`.
 * - First breach locks for 2 minutes, second within the decay window for 5 minutes,
 *   and third+ for 15 minutes.
 * - Retries attempted while already locked do not escalate strikes early.
 * - Counting buckets are cleared on lockout so the next retry after waiting starts fresh.
 */
export async function rateLimitProgressive(
  key: string,
  limit: number,
  windowSeconds: number,
  options: ProgressiveRateLimitOptions = {}
): Promise<RateLimitResult> {
  const safeLimit = Math.max(1, limit);
  const safeWindowSec = Math.max(1, windowSeconds);
  const steps = options.cooldownSteps?.length ? options.cooldownSteps : PROGRESSIVE_LOCKOUT_SECONDS;
  const strikeDecaySec = Math.max(60, options.strikeDecaySeconds ?? 60 * 60);

  const nowMs = Date.now();
  const now = new Date(nowMs);
  const lockKey = `${key}:lock`;
  const strikeKey = `${key}:strikes`;

  const windowSizeMs = safeWindowSec * 1000;
  const windowStartMs = Math.floor(nowMs / windowSizeMs) * windowSizeMs;
  const prevWindowStartMs = windowStartMs - windowSizeMs;
  const windowStart = new Date(windowStartMs);
  const windowEndMs = windowStartMs + windowSizeMs;
  const defaultExpiresAt = new Date(windowStartMs + windowSizeMs * 2);

  try {
    await connectToDatabase();

    // 1. If an active cooldown lock exists, enforce remaining time without escalating strikes.
    const activeLock = await RateLimitBucket.findOne({ key: lockKey }).lean();
    if (activeLock && new Date(activeLock.expiresAt).getTime() > nowMs) {
      const lockExpiresMs = new Date(activeLock.expiresAt).getTime();
      const retryAfterSeconds = Math.max(1, Math.ceil((lockExpiresMs - nowMs) / 1000));
      return {
        allowed: false,
        count: safeLimit + 1,
        limit: safeLimit,
        remaining: 0,
        retryAfterSeconds,
        resetSeconds: Math.ceil(lockExpiresMs / 1000),
        windowStart: new Date(activeLock.windowStart),
        expiresAt: new Date(activeLock.expiresAt),
      };
    }

    // 2. Evaluate the regular sliding-window counter.
    const baseResult = await rateLimit(key, safeLimit, safeWindowSec, options);
    if (baseResult.degraded || baseResult.allowed) {
      return baseResult;
    }

    // 3. Concurrent-race guard: if a parallel request just wrote a fresh lock, reuse it.
    const raceLock = await RateLimitBucket.findOne({
      key: lockKey,
      expiresAt: { $gt: now },
    }).lean();
    if (raceLock) {
      const raceExpiresMs = new Date(raceLock.expiresAt).getTime();
      return {
        ...baseResult,
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((raceExpiresMs - nowMs) / 1000)),
        resetSeconds: Math.ceil(raceExpiresMs / 1000),
        expiresAt: new Date(raceLock.expiresAt),
      };
    }

    // 4. Advance strike counter (resets if previous strike expired past decay window).
    const strikeExpiresAt = new Date(nowMs + strikeDecaySec * 1000);
    let strikeDoc = await RateLimitBucket.findOneAndUpdate<IRateLimitBucket>(
      { key: strikeKey, expiresAt: { $gt: now } },
      { $inc: { count: 1 }, $set: { expiresAt: strikeExpiresAt } },
      { returnDocument: "after" }
    );
    if (!strikeDoc) {
      try {
        strikeDoc = await RateLimitBucket.findOneAndUpdate<IRateLimitBucket>(
          { key: strikeKey },
          { $set: { count: 1, windowStart: now, expiresAt: strikeExpiresAt } },
          { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
        );
      } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
        strikeDoc = await RateLimitBucket.findOneAndUpdate<IRateLimitBucket>(
          { key: strikeKey },
          { $inc: { count: 1 }, $set: { expiresAt: strikeExpiresAt } },
          { returnDocument: "after" }
        );
      }
    }

    const strikeCount = Math.max(1, strikeDoc?.count ?? 1);
    const cooldownSec = resolveProgressiveCooldownSeconds(strikeCount, steps);
    const lockExpiresAt = new Date(nowMs + cooldownSec * 1000);

    await Promise.all([
      RateLimitBucket.findOneAndUpdate<IRateLimitBucket>(
        { key: lockKey },
        { $set: { count: strikeCount, windowStart: now, expiresAt: lockExpiresAt } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
      ),
      RateLimitBucket.updateMany(
        { key: { $in: [`${key}:${windowStartMs}`, `${key}:${prevWindowStartMs}`] } },
        { $set: { count: 0 } }
      ),
    ]);

    return {
      ...baseResult,
      allowed: false,
      remaining: 0,
      retryAfterSeconds: cooldownSec,
      resetSeconds: Math.ceil(lockExpiresAt.getTime() / 1000),
      expiresAt: lockExpiresAt,
    };
  } catch (error) {
    securityLog("rate_limit.store_error", {
      scope: keyScope(key),
      failClosed: Boolean(options.failClosed),
      message: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });

    return buildDegradedRateLimitResult(
      keyScope(key),
      safeLimit,
      safeWindowSec,
      nowMs,
      windowStart,
      windowEndMs,
      defaultExpiresAt,
      options.failClosed,
      error
    );
  }
}

/**
 * Checks dual rate limits in parallel: one for client IP (with HMAC hashing)
 * and optionally one for authenticated account / email.
 */
export async function checkDualRateLimit(options: {
  request: NextRequest;
  prefix: string;
  ipLimit: { limit: number; windowSeconds: number };
  accountLimit?: { identifier: string; limit: number; windowSeconds: number };
}): Promise<RateLimitResult> {
  const rawIp = clientIp(options.request);
  const hashedIp = hashIp(rawIp);
  const ipKey = `${options.prefix}:ip:${hashedIp}`;

  const tasks: Promise<RateLimitResult>[] = [
    rateLimit(ipKey, options.ipLimit.limit, options.ipLimit.windowSeconds),
  ];

  if (options.accountLimit && options.accountLimit.identifier) {
    const safeId = options.accountLimit.identifier.toLowerCase().trim();
    const accountKey = `${options.prefix}:account:${safeId}`;
    tasks.push(
      rateLimit(accountKey, options.accountLimit.limit, options.accountLimit.windowSeconds)
    );
  }

  const results = await Promise.all(tasks);
  const ipRes = results[0];
  const accountRes = results[1];

  if (accountRes && !accountRes.allowed) {
    return accountRes;
  }
  return ipRes;
}

/**
 * Creates standard HTTP 429 response with canonical RFC 6585 and RateLimit headers.
 * When fail-closed mode trips because the MongoDB rate-limit store is unreachable
 * (`result.degraded`), returns HTTP 503 instead of a misleading 429 throttle error.
 */
export function createRateLimitResponse(
  result: RateLimitResult,
  customMessage?: string
): NextResponse {
  if (result.degraded) {
    return NextResponse.json(
      {
        error: "Service is temporarily unavailable due to a database connection issue. Please try again shortly.",
        code: "RATE_LIMIT_STORE_UNAVAILABLE",
        retryAfterSeconds: result.retryAfterSeconds,
      },
      {
        status: 503,
        headers: {
          "Retry-After": String(result.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const message =
    customMessage ||
    "Too many requests. Please wait a few moments before trying again.";

  return NextResponse.json(
    {
      error: message,
      retryAfterSeconds: result.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(result.resetSeconds),
        "Cache-Control": "no-store",
      },
    }
  );
}

/**
 * Attaches Retry-After and X-RateLimit-* headers to any standard Response/NextResponse.
 */
export function applyRateLimitHeaders<T extends Response>(
  response: T,
  result: RateLimitResult
): T {
  response.headers.set("Retry-After", String(result.retryAfterSeconds));
  response.headers.set("X-RateLimit-Limit", String(result.limit));
  response.headers.set("X-RateLimit-Remaining", String(result.remaining));
  response.headers.set("X-RateLimit-Reset", String(result.resetSeconds));
  return response;
}
