/**
 * Server error reporting (audit: monitoring). Sentry is never contacted:
 * these tests check what would be sent, that nothing is sent without a DSN,
 * and that requests, cookies, query strings and secrets are stripped.
 */
import test, { describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ZodError, z } from "zod";
import type { ErrorEvent } from "@sentry/nextjs";
import {
  recordError,
  setErrorSink,
  clearErrorBuffer,
  recordBackgroundError,
  type RecentErrorEntry,
} from "../../src/server/observability/error-buffer.ts";
import {
  entryToCapture,
  initErrorReporting,
  isErrorReportingEnabled,
  redactSecrets,
  reportError,
  scrubEvent,
  stripQuery,
} from "../../src/server/observability/error-reporter.ts";
import { mapErrorToResponse, BadRequestError } from "../../src/server/http/api-errors.ts";
import { validateServerEnv } from "../../src/server/env/env-schema.ts";
import { getServerConfig } from "../../src/server/env/config.ts";

const entry = (severity: RecentErrorEntry["severity"], extra: Partial<RecentErrorEntry> = {}): RecentErrorEntry => ({
  timestamp: new Date().toISOString(),
  method: "POST",
  url: "/api/payments/abc/retry?token=SECRET_TOKEN",
  statusCode: 500,
  message: "boom",
  severity,
  ...extra,
});

afterEach(() => {
  setErrorSink(undefined);
  clearErrorBuffer();
});

describe("error buffer sink", () => {
  test("only ERROR and CRITICAL entries reach the sink, with the original error", () => {
    const seen: Array<[RecentErrorEntry, unknown]> = [];
    setErrorSink((e, err) => seen.push([e, err]));
    const original = new Error("db down");
    recordError(entry("INFO"));
    recordError(entry("WARNING"));
    recordError(entry("ERROR"), original);
    recordError(entry("CRITICAL"));
    assert.deepEqual(seen.map(([e]) => e.severity), ["ERROR", "CRITICAL"]);
    assert.equal(seen[0][1], original);
  });

  test("a sink that throws never breaks the caller", () => {
    setErrorSink(() => {
      throw new Error("sentry unreachable");
    });
    assert.doesNotThrow(() => recordError(entry("ERROR")));
  });

  test("a mapped 500 forwards the thrown error; a 400 or validation error does not", (t) => {
    t.mock.method(console, "error", () => {});
    const seen: unknown[] = [];
    setErrorSink((_e, err) => seen.push(err));
    const thrown = new Error("unexpected");
    mapErrorToResponse(thrown, "Internal server error", { method: "GET", url: "/api/x" });
    mapErrorToResponse(new BadRequestError("bad"), "x");
    let zodError: ZodError | undefined;
    try {
      z.object({ a: z.string() }).parse({});
    } catch (e) {
      zodError = e as ZodError;
    }
    mapErrorToResponse(zodError, "x");
    assert.deepEqual(seen, [thrown]);
  });

  test("background job failures are forwarded with their error", () => {
    const seen: unknown[] = [];
    setErrorSink((_e, err) => seen.push(err));
    const err = new Error("meta queue failed");
    recordBackgroundError("meta-queue-worker", err);
    assert.deepEqual(seen, [err]);
  });
});

describe("what would be sent", () => {
  test("query strings and fragments are removed from paths", () => {
    assert.equal(stripQuery("/api/payments/abc/retry?token=x"), "/api/payments/abc/retry");
    assert.equal(stripQuery("https://angkon.com.bd/a#frag"), "https://angkon.com.bd/a");
    assert.equal(stripQuery("/plain"), "/plain");
  });

  test("secret-looking keys are redacted at any depth", () => {
    const out = redactSecrets({
      tranId: "T1",
      nested: { password: "p", list: [{ apiKey: "k", ok: 1 }], authorization: "Bearer x" },
      val_id: "v",
      cronSecret: "c",
    });
    assert.deepEqual(out, {
      tranId: "T1",
      nested: { password: "[redacted]", list: [{ apiKey: "[redacted]", ok: 1 }], authorization: "[redacted]" },
      val_id: "[redacted]",
      cronSecret: "[redacted]",
    });
  });

  test("an event keeps only the request method and path; no user, cookies or headers", () => {
    const event = scrubEvent({
      type: undefined,
      request: {
        method: "POST",
        url: "https://angkon.com.bd/api/payments/x/retry?token=abc",
        cookies: { nb_session: "jwt" },
        headers: { authorization: "Bearer s", cookie: "nb_session=jwt" },
        data: { email: "a@b.c" },
        query_string: "token=abc",
      },
      user: { email: "a@b.c", ip_address: "1.2.3.4" },
      extra: { token: "t", orderNumber: "ANG-1" },
      breadcrumbs: [{ category: "fetch", data: { url: "https://x.test/cb?val_id=1", password: "p" } }],
    } as ErrorEvent);
    assert.deepEqual(event.request, { method: "POST", url: "https://angkon.com.bd/api/payments/x/retry" });
    assert.equal(event.user, undefined);
    assert.deepEqual(event.extra, { token: "[redacted]", orderNumber: "ANG-1" });
    assert.deepEqual(event.breadcrumbs?.[0].data, { url: "https://x.test/cb", password: "[redacted]" });
  });

  test("an entry without an error becomes an Error with its message, stack and tags", () => {
    const { exception, context } = entryToCapture(entry("CRITICAL", { code: "DB_DOWN", stack: "Error: boom\n  at x" }));
    assert.ok(exception instanceof Error);
    assert.equal((exception as Error).message, "boom");
    assert.equal((exception as Error).stack, "Error: boom\n  at x");
    assert.equal(context.level, "fatal");
    assert.deepEqual(context.tags, { source: "api", status: "500", code: "DB_DOWN" });
    assert.equal(context.extra.path, "/api/payments/abc/retry");
  });
});

describe("configuration", () => {
  test("without SENTRY_DSN nothing starts and reportError is a no-op", () => {
    const saved = process.env.SENTRY_DSN;
    delete process.env.SENTRY_DSN;
    try {
      assert.equal(initErrorReporting(), false);
      assert.equal(isErrorReportingEnabled(), false);
      assert.doesNotThrow(() => reportError(new Error("x"), { area: "payments", action: "test" }));
    } finally {
      if (saved !== undefined) process.env.SENTRY_DSN = saved;
    }
  });

  test("SENTRY_DSN must be an http(s) URL; SENTRY_ENVIRONMENT defaults to NODE_ENV", () => {
    const base = { NODE_ENV: "development", DATABASE_URL: "mongodb://127.0.0.1:27017/angkon_test", JWT_SECRET: "a_local_jwt_secret_0123456789" };
    assert.ok(validateServerEnv({ ...base, SENTRY_DSN: "not a url" }, { strict: true }).errors.SENTRY_DSN);
    assert.equal(
      validateServerEnv({ ...base, SENTRY_DSN: "https://key@o1.ingest.sentry.io/1" }, { strict: true }).errors.SENTRY_DSN,
      undefined
    );
    assert.equal(getServerConfig({ ...base }).observability.sentryEnvironment, "development");
    assert.equal(getServerConfig({ ...base, SENTRY_ENVIRONMENT: "staging" }).observability.sentryEnvironment, "staging");
    assert.equal(getServerConfig({ ...base }).observability.sentryDsn, null);
  });
});
