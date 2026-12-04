import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { z } from "zod";
import {
  formatEnvValidationErrors,
  validateServerEnv,
  validateStartupEnv,
} from "../src/server/env/env-schema";
import {
  DEFAULT_STOREFRONT_SITE_URL,
  getServerConfig,
  isMetaSuiteEnabledFromEnv,
  parseBoundedInt,
  resolveEnvMetaToken,
  resolveEnvPixelId,
  resolveSiteUrlFromEnv,
} from "../src/server/env/config";
import {
  getPublicSiteUrl,
  isPublicMetaRoutesEnabled,
} from "../src/lib/public-env";
import {
  AppError,
  BadRequestError,
  Errors,
  HttpError,
  mapErrorToResponse,
} from "../src/server/http/api-errors";
import {
  classifySeverity,
  clearErrorBuffer,
  countErrorsSince,
  getRecentErrors,
  recordBackgroundError,
  recordError,
} from "../src/server/observability/error-buffer";

test("Zod env validation: valid development and production configs pass without leaking secrets", () => {
  const devResult = validateServerEnv({
    NODE_ENV: "development",
    PORT: "3001",
    DATABASE_URL: "mongodb+srv://user:supersecret@cluster0.example.mongodb.net/angkon_dev",
    JWT_SECRET: "a_valid_dev_jwt_secret_over_16_chars",
  });

  assert.equal(devResult.valid, true);
  assert.equal(devResult.environment, "development");
  assert.equal(devResult.config?.PORT, 3001);
  assert.equal(devResult.summary.hasDatabaseUrl, true);
  assert.equal(devResult.summary.hasJwtSecret, true);
  assert.equal(JSON.stringify(devResult.summary).includes("supersecret"), false);

  const prodResult = validateServerEnv(
    {
      NODE_ENV: "production",
      PORT: "3000",
      DATABASE_URL: "mongodb+srv://produser:prodpass999@cluster0.example.mongodb.net/angkon",
      JWT_SECRET: "production_secret_with_more_than_thirty_two_characters",
      CRON_SECRET: "a_separate_production_cron_secret_value",
    },
    { strict: true }
  );

  assert.equal(prodResult.valid, true);
  assert.equal(prodResult.environment, "production");
  assert.equal(JSON.stringify(prodResult.summary).includes("prodpass999"), false);
});

test("Zod env validation: strict in every environment (ShaplaTrade style)", () => {
  // Development without required values is invalid, not just a warning.
  const devMissing = validateServerEnv({ NODE_ENV: "development" }, { strict: true });
  assert.equal(devMissing.valid, false);
  assert.ok(devMissing.errors.DATABASE_URL?.length, "DATABASE_URL is required in development");
  assert.ok(devMissing.errors.JWT_SECRET?.length, "JWT_SECRET is required in development");

  const devShortJwt = validateServerEnv(
    {
      NODE_ENV: "development",
      DATABASE_URL: "mongodb+srv://u:p@cluster0.example.mongodb.net/angkon_dev",
      JWT_SECRET: "too_short",
    },
    { strict: true }
  );
  assert.equal(devShortJwt.valid, false);
  assert.ok(devShortJwt.errors.JWT_SECRET?.length);

  // Production rejects the built-in development JWT fallback.
  const prodFallback = validateServerEnv(
    {
      NODE_ENV: "production",
      DATABASE_URL: "mongodb+srv://u:p@cluster0.example.mongodb.net/angkon",
      JWT_SECRET: "angkon_local_dev_only_jwt_secret_change_me",
    },
    { strict: true }
  );
  assert.equal(prodFallback.valid, false);
  assert.ok(prodFallback.errors.JWT_SECRET?.length);

  // `next build` checks syntax only, so builds do not need runtime secrets.
  const buildPhase = validateServerEnv({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" });
  assert.equal(buildPhase.valid, true);

  // APP_ENVIRONMENT is ignored: NODE_ENV alone decides.
  const ignored = validateServerEnv({ NODE_ENV: "development", APP_ENVIRONMENT: "production" }, { strict: false });
  assert.equal(ignored.environment, "development");
});

test("validateStartupEnv stops a development server with missing required values", () => {
  const keys = ["NODE_ENV", "NEXT_PHASE", "DATABASE_URL", "MONGODB_URI", "MONGODB_URL", "JWT_SECRET"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const originalError = console.error;
  try {
    for (const k of keys) delete process.env[k];
    (process.env as Record<string, string>).NODE_ENV = "development";
    console.error = () => {};
    assert.throws(() => validateStartupEnv(), /Invalid environment configuration \(development\)/);
  } finally {
    console.error = originalError;
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test("Zod env validation: rejects invalid URIs, ports, pool bounds, conflicting DBs, and weak prod JWT", () => {
  const invalid = validateServerEnv(
    {
      NODE_ENV: "production",
      PORT: "99999",
      DATABASE_URL: "postgres://user:secretpass@localhost:5432/angkon",
      MONGODB_URI: "mongodb+srv://user:secretpass@other.example.mongodb.net/angkon_dev",
      MONGODB_MIN_POOL_SIZE: "20",
      MONGODB_MAX_POOL_SIZE: "5",
      JWT_SECRET: "short",
    },
    { strict: true }
  );

  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.PORT?.length);
  assert.ok(invalid.errors.DATABASE_URL?.length);
  assert.ok(invalid.errors.MONGODB_MIN_POOL_SIZE?.length);
  assert.ok(invalid.errors.JWT_SECRET?.length);

  const formatted = formatEnvValidationErrors(invalid.errors);
  assert.equal(formatted.includes("secretpass"), false);
  assert.equal(formatted.includes("short"), false);
});

test("AppError & Errors factories remain compatible with HttpError", () => {
  const bad = Errors.badRequest("Invalid quantity", { field: "qty" });
  assert.ok(bad instanceof AppError);
  assert.ok(bad instanceof HttpError);
  assert.equal(bad.status, 400);
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.code, "BAD_REQUEST");
  assert.deepEqual(bad.details, { field: "qty" });

  const locked = Errors.locked("Too many attempts", { retryAfterSeconds: 120 });
  assert.equal(locked.status, 423);
  assert.equal(locked.code, "ACCOUNT_LOCKED");

  const legacy = new BadRequestError("Legacy error");
  assert.ok(legacy instanceof HttpError);
  assert.equal(legacy.statusCode, 400);
});

test("mapErrorToResponse: handles ZodError, Mongoose errors, DB outages, and prod 5xx redaction", async () => {
  clearErrorBuffer();

  // 1. ZodError -> 400 VALIDATION_ERROR
  const schema = z.object({ qty: z.number().int().positive() });
  const parsed = schema.safeParse({ qty: -1 });
  assert.equal(parsed.success, false);
  const zodRes = mapErrorToResponse(parsed.error, "Fallback", {
    method: "POST",
    url: "/api/orders",
  });
  assert.equal(zodRes.status, 400);
  const zodBody = (await zodRes.json()) as {
    code: string;
    details: Record<string, string[]>;
    requestId: string;
  };
  assert.equal(zodBody.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(zodBody.details.qty));
  assert.ok(zodBody.requestId);

  // 2. Duplicate key -> 409 DUPLICATE_KEY
  const dupRes = mapErrorToResponse({ code: 11000 }, "Fallback", {
    method: "POST",
    url: "/api/admin/products",
  });
  assert.equal(dupRes.status, 409);
  assert.equal(((await dupRes.json()) as { code: string }).code, "DUPLICATE_KEY");

  // 3. Infrastructure failure -> 503 DATABASE_UNAVAILABLE + CRITICAL buffer entry
  const infraErr = new Error("MongoServerSelectionError: connection timed out");
  infraErr.name = "MongoServerSelectionError";
  const infraRes = mapErrorToResponse(infraErr, "Fallback", {
    method: "GET",
    url: "/api/products",
  });
  assert.equal(infraRes.status, 503);
  assert.equal(((await infraRes.json()) as { code: string }).code, "DATABASE_UNAVAILABLE");

  // 4. Production redaction for unknown 500s
  const mutableEnv = process.env as Record<string, string | undefined>;
  const prevNodeEnv = mutableEnv.NODE_ENV;
  try {
    mutableEnv.NODE_ENV = "production";
    const internalRes = mapErrorToResponse(new Error("Sensitive internal SQL/stack hint"), "Something went wrong", {
      method: "POST",
      url: "/api/checkout",
    });
    assert.equal(internalRes.status, 500);
    const internalBody = (await internalRes.json()) as { error: string; code: string };
    assert.equal(internalBody.code, "INTERNAL_ERROR");
    assert.equal(internalBody.error, "Something went wrong");
  } finally {
    mutableEnv.NODE_ENV = prevNodeEnv;
  }

  const recent = getRecentErrors({ includeStack: false });
  assert.equal(recent.length, 4);
  assert.equal(recent[0].url, "/api/checkout");
  assert.equal(recent[0].severity, "ERROR");
  assert.equal(recent[1].severity, "CRITICAL");
  assert.equal(recent[1].stack, undefined);
});

test("error-buffer: classifies severity, caps at 200 entries, and counts recent errors", () => {
  clearErrorBuffer();

  assert.equal(classifySeverity(404), "INFO");
  assert.equal(classifySeverity(400), "WARNING");
  assert.equal(classifySeverity(500), "ERROR");
  assert.equal(classifySeverity(500, true), "CRITICAL");

  for (let i = 0; i < 210; i++) {
    recordError({
      timestamp: new Date().toISOString(),
      method: "GET",
      url: `/api/item/${i}`,
      statusCode: 500,
      message: `Err ${i}`,
      stack: "stack-trace",
      severity: "ERROR",
    });
  }

  const withoutStacks = getRecentErrors({ includeStack: false });
  assert.equal(withoutStacks.length, 200);
  assert.equal(withoutStacks[0].url, "/api/item/209");
  assert.equal(withoutStacks[199].url, "/api/item/10");
  assert.equal(withoutStacks[0].stack, undefined);

  const withStacks = getRecentErrors({ includeStack: true, limit: 5 });
  assert.equal(withStacks.length, 5);
  assert.equal(withStacks[0].stack, "stack-trace");

  recordBackgroundError("meta-queue-worker", new Error("Worker pass failed"));
  const jobs = getRecentErrors({ limit: 1 });
  assert.equal(jobs[0].method, "JOB");
  assert.equal(jobs[0].url, "meta-queue-worker");

  assert.equal(countErrorsSince(new Date(Date.now() - 60_000), "ERROR"), 200);
  assert.equal(countErrorsSince(new Date(Date.now() - 60_000), "CRITICAL"), 0);
});

test("Readiness, system errors route, instrumentation, and worker wiring match contract", () => {
  const readySrc = fs.readFileSync("src/app/api/ready/route.ts", "utf8");
  assert.ok(readySrc.includes('export const dynamic = "force-dynamic"'));
  assert.ok(readySrc.includes("connectToDatabase"));
  assert.ok(readySrc.includes("validateServerEnv"));
  assert.ok(readySrc.includes("status: 503"));

  const errorsRouteSrc = fs.readFileSync("src/app/api/admin/system/errors/route.ts", "utf8");
  assert.ok(errorsRouteSrc.includes("withAdminRoute"));
  assert.ok(errorsRouteSrc.includes("superAdminOnly: true"));
  assert.ok(errorsRouteSrc.includes("getRecentErrors"));
  assert.ok(errorsRouteSrc.includes("!getServerConfig().env.nodeEnvIsProduction"));

  const instrumentationSrc = fs.readFileSync("src/instrumentation.ts", "utf8");
  assert.ok(instrumentationSrc.includes("validateStartupEnv"));

  const workerSrc = fs.readFileSync("src/server/jobs/meta-queue-worker.ts", "utf8");
  assert.ok(workerSrc.includes("recordBackgroundError"));
});

test("Centralized server & public config prevents NaN pools and unifies URL/Meta/Pixel aliases", () => {
  assert.equal(parseBoundedInt("abc", 5, 1, 200), 5);
  assert.equal(parseBoundedInt("-10", 5, 1, 200), 5);
  assert.equal(parseBoundedInt("25", 5, 1, 200), 25);

  const cfg = getServerConfig({
    NODE_ENV: "production",
    MONGODB_MAX_POOL_SIZE: "not_a_number",
    MONGODB_MIN_POOL_SIZE: "50",
    MONGODB_WAIT_QUEUE_TIMEOUT_MS: "invalid",
    NEXT_PUBLIC_SITE_URL: "https://www.angkon.net///",
    NEXT_PUBLIC_FACEBOOK_PIXEL_ID: "pixel_999",
    META_MARKETING_API_TOKEN: "tok_1",
    TRUST_CLOUDFLARE_IP_HEADER: "true",
    CSRF_TRUSTED_ORIGINS: " https://www.angkon.net , https://angkon.net ",
  });

  assert.equal(cfg.mongo.maxPoolSize, 5);
  assert.equal(cfg.mongo.minPoolSize, 5);
  assert.equal(cfg.mongo.waitQueueTimeoutMS, 5000);
  assert.equal(cfg.urls.siteUrl, DEFAULT_STOREFRONT_SITE_URL);
  assert.equal(cfg.meta.pixelId, "pixel_999");
  assert.equal(cfg.meta.marketingApiToken, "tok_1");
  assert.equal(cfg.security.trustCloudflareIpHeader, true);
  assert.deepEqual(cfg.security.csrfTrustedOrigins, [
    "https://www.angkon.net",
    "https://angkon.net",
  ]);

  assert.equal(resolveSiteUrlFromEnv({ SITE_URL: "https://staging.angkon.net/" }), "https://staging.angkon.net");
  assert.equal(resolveSiteUrlFromEnv({}), DEFAULT_STOREFRONT_SITE_URL);
  assert.equal(isMetaSuiteEnabledFromEnv({ NEXT_PUBLIC_DISABLE_META_ROUTES: "true" }), false);
  assert.equal(isMetaSuiteEnabledFromEnv({ DISABLE_META_SUITE: "true" }), true, "removed alias is ignored");
  assert.equal(isMetaSuiteEnabledFromEnv({}), true);
  assert.equal(resolveEnvPixelId({ META_PIXEL_ID: "px_1" }), "px_1");
  assert.equal(resolveEnvMetaToken({ META_MARKETING_API_TOKEN: "cat_1" }), "cat_1");
  assert.equal(resolveEnvMetaToken({ META_ACCESS_TOKEN: "old" }), "", "removed alias is ignored");

  const mutableEnv = process.env as Record<string, string | undefined>;
  const prevDisable = mutableEnv.NEXT_PUBLIC_DISABLE_META_ROUTES;
  const prevSite = mutableEnv.NEXT_PUBLIC_SITE_URL;
  try {
    mutableEnv.NEXT_PUBLIC_DISABLE_META_ROUTES = "true";
    mutableEnv.NEXT_PUBLIC_SITE_URL = "https://preview.angkon.net/";
    assert.equal(isPublicMetaRoutesEnabled(), false);
    assert.equal(getPublicSiteUrl(), "https://preview.angkon.net");
  } finally {
    if (prevDisable === undefined) delete mutableEnv.NEXT_PUBLIC_DISABLE_META_ROUTES;
    else mutableEnv.NEXT_PUBLIC_DISABLE_META_ROUTES = prevDisable;
    if (prevSite === undefined) delete mutableEnv.NEXT_PUBLIC_SITE_URL;
    else mutableEnv.NEXT_PUBLIC_SITE_URL = prevSite;
  }
});

test("Zod env schema catches invalid payment/courier values and warns on deprecated env vars", () => {
  const result = validateServerEnv({
    NODE_ENV: "development",
    SSLCOMMERZ_MODE: "live",
    SSLCOMMERZ_IS_LIVE: "false",
    PAYMENT_CALLBACK_BASE_URL: "ftp://invalid.example",
    PATHAO_ITEM_WEIGHT: "-2",
    NEXT_PUBLIC_ENABLE_META_ROUTES: "false",
    ADMIN_PASSWORD: "legacy-unused-password",
    NEXTAUTH_URL: "https://angkon.net",
    CLOUDINARY_CLOUD_NAME: "cloud-a",
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "cloud-b",
  });

  assert.equal(result.valid, false);
  assert.ok(result.errors.PAYMENT_CALLBACK_BASE_URL?.length);
  assert.ok(result.errors.PATHAO_ITEM_WEIGHT?.length);
  assert.ok(result.summary.warningCount >= 4);
  assert.ok(result.summary.warnings.some((w) => w.includes("NEXT_PUBLIC_DISABLE_META_ROUTES")));
  assert.ok(result.summary.warnings.some((w) => w.includes("ADMIN_USERNAME")));
  assert.ok(result.summary.warnings.some((w) => w.includes("NEXTAUTH_URL")));
  assert.ok(result.summary.warnings.some((w) => w.includes("SSLCOMMERZ_MODE=live")));
});

test("removed settings are ignored and named in a warning", () => {
  const result = validateServerEnv({
    NODE_ENV: "development",
    DATABASE_URL: "mongodb://127.0.0.1:27017/angkon_dev",
    JWT_SECRET: "a-local-secret-of-32-characters!!",
    ENABLE_REAL_EMAIL: "true",
    FORCE_LIVE_COURIER_TEST: "true",
  });
  assert.equal(result.valid, true, "a removed setting must never stop the server");
  const warning = result.summary.warnings.find((w) => w.includes("removed settings"));
  assert.ok(warning?.includes("ENABLE_REAL_EMAIL") && warning.includes("FORCE_LIVE_COURIER_TEST"));
});

test("Env templates & proxy follow standardized runtime contract without dead flags", () => {
  const envExample = fs.readFileSync(".env.example", "utf8");
  const proxySrc = fs.readFileSync("src/proxy.ts", "utf8");

  // ShaplaTrade layout: .env.example is the only committed template.
  assert.equal(fs.existsSync(".env.production.example"), false, ".env.production.example must not exist");
  assert.equal(fs.existsSync(".env.test.example"), false, ".env.test.example must not exist");

  for (const deadVar of [
    "NEXT_PUBLIC_ENABLE_META_ROUTES",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD",
    "NEXTAUTH_URL",
    "ALLOW_PRODUCTION_DB_ACCESS",
    "DATABASE_URL_DEV",
  ]) {
    assert.equal(envExample.includes(deadVar), false, `.env.example must not include dead ${deadVar}`);
  }

  // NODE_ENV only: no active APP_ENVIRONMENT or NODE_ENV assignment in the template.
  assert.equal(/^APP_ENVIRONMENT=/m.test(envExample), false, ".env.example must not set APP_ENVIRONMENT");
  assert.equal(/^NODE_ENV=/m.test(envExample), false, ".env.example must not pin NODE_ENV");

  assert.ok(envExample.includes("NEXT_PUBLIC_DISABLE_META_ROUTES=false"));
  assert.ok(envExample.includes("Production: https://www.angkon.net"));
  assert.equal((envExample.match(/^DATABASE_URL=/gm) ?? []).length, 1, ".env.example should define DATABASE_URL once");
  assert.equal((envExample.match(/^JWT_SECRET=/gm) ?? []).length, 1, ".env.example should define JWT_SECRET once");

  const fnBody = proxySrc.slice(proxySrc.indexOf("async function verifyToken"));
  assert.ok(
    fnBody.includes('const JWT_SECRET = process.env.JWT_SECRET?.trim() || "";'),
    "src/proxy.ts must read JWT_SECRET inside verifyToken at request time"
  );
});

test("Expanded server config normalizes courier, payment, email, cloudinary, and security fields safely", () => {
  const fullCfg = getServerConfig({
    NODE_ENV: "production",
    PRIMARY_TENANT_ID: "angkon-custom",
    PORT: "8080",
    SSLCOMMERZ_MODE: "live",
    SSLCOMMERZ_TIMEOUT_MS: "bad-int",
    PAYMENT_SESSION_TTL_MINUTES: "180",
    PAYMENT_CALLBACK_BASE_URL: "https://www.angkon.net/",
    COURIER_MODE: "live",
    STEADFAST_LIVE_BOOKING_ENABLED: "true",
    STEADFAST_WEBHOOK_SECRET: "sf_sec_1",
    PATHAO_BASE_URL: "https://api-hermes.pathao.com/",
    PATHAO_ITEM_WEIGHT: "invalid",
    REDX_BASE_URL: "https://openapi.redx.com.bd/v1.0.0-beta/",
    ECOURIER_PACKAGE_CODE: "#9999",
    CLOUDINARY_CLOUD_NAME: "demo-cloud",
    CLOUDINARY_API_KEY: "demo-key",
    CLOUDINARY_API_SECRET: "demo-sec",
    EMAIL_FROM: "Orders <orders@angkon.net>",
    META_TOKEN_ROTATION_KEYS: "old1, old2; old3",
  });

  assert.equal(fullCfg.env.tenantId, "angkon-custom");
  assert.equal(fullCfg.env.nodeEnvIsProduction, true);
  assert.equal(fullCfg.urls.explicitCallbackBaseUrl, "https://www.angkon.net");
  assert.equal(fullCfg.sslcommerz.timeoutMs, 15000);
  assert.equal(fullCfg.sslcommerz.sessionTtlMinutes, 180);
  assert.equal(fullCfg.courier.steadfast.webhookToken, "sf_sec_1");
  assert.equal(fullCfg.courier.pathao.baseUrl, "https://api-hermes.pathao.com");
  assert.equal(fullCfg.courier.pathao.itemWeight, 0.5);
  assert.equal(fullCfg.courier.redx.baseUrl, "https://openapi.redx.com.bd/v1.0.0-beta");
  assert.equal(fullCfg.courier.ecourier.packageCode, "#9999");
  assert.equal(fullCfg.cloudinary.configured, true);
  assert.equal(fullCfg.email.from, "Orders <orders@angkon.net>");
  assert.deepEqual(fullCfg.security.tokenRotationKeys, ["old1", "old2", "old3"]);
  assert.equal("enableProductionEvents" in fullCfg.meta, false);
  assert.equal("enableRealEmail" in fullCfg.email, false);
});
