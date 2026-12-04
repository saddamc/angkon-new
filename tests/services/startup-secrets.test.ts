/**
 * Secrets at startup and on the cron routes (audit H-5 and C-2):
 * - production refuses to start without a CRON_SECRET of its own (at least 16
 *   characters, not equal to JWT_SECRET); the cron secret never falls back to
 *   the JWT signing key;
 * - production refuses secrets that have appeared in this repository;
 * - cron routes accept the secret only in the Authorization header, never in
 *   the URL (?secret= / ?key=), where it would reach access logs.
 * Nothing contacts a database.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { validateServerEnv } from "../../src/server/env/env-schema.ts";
import { getCronSecret } from "../../src/server/env/index.ts";
import { authorizeCronOrAdmin } from "../../src/server/security/cron-auth.ts";
import { RateLimitBucket } from "../../src/models/RateLimitBucket.ts";
import * as courierSyncRoute from "../../src/app/api/cron/courier-sync/route.ts";
import * as metaSyncRoute from "../../src/app/api/cron/meta-sync/route.ts";
import * as reconcileRoute from "../../src/app/api/payments/reconcile/route.ts";
import * as legacyReconcileRoute from "../../src/app/api/payment/sslcommerz/reconcile/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const PROD_BASE = {
  NODE_ENV: "production",
  PORT: "3000",
  DATABASE_URL: "mongodb://127.0.0.1:27017/angkon_test",
  JWT_SECRET: "a_fresh_production_jwt_secret_0123456789",
  CRON_SECRET: "a_separate_production_cron_secret_987654",
};

const errorsFor = (env: Record<string, string | undefined>, key: string) =>
  validateServerEnv(env, { strict: true }).errors[key] || [];

describe("startup validation of secrets", () => {
  test("a production config with distinct JWT and cron secrets is valid", () => {
    const result = validateServerEnv(PROD_BASE, { strict: true });
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.equal(result.summary.hasCronSecret, true);
  });

  test("production requires CRON_SECRET", () => {
    const env = { ...PROD_BASE, CRON_SECRET: undefined };
    assert.equal(validateServerEnv(env, { strict: true }).valid, false);
    assert.ok(errorsFor(env, "CRON_SECRET").length > 0);
  });

  test("production refuses a CRON_SECRET equal to JWT_SECRET", () => {
    const env = { ...PROD_BASE, CRON_SECRET: PROD_BASE.JWT_SECRET };
    assert.ok(errorsFor(env, "CRON_SECRET").length > 0);
  });

  test("production refuses a CRON_SECRET shorter than 16 characters", () => {
    const env = { ...PROD_BASE, CRON_SECRET: "short" };
    assert.ok(errorsFor(env, "CRON_SECRET").length > 0);
  });

  for (const leaked of [
    "angkon_secure_jwt_secret_2026",
    "angkon_catalog_secret_key_2026_fallback",
    "angkon_meta_secure_token_secret_key_2026_primary",
    "angkon_local_dev_only_jwt_secret_change_me",
    "angkon-test-jwt-secret-key-at-least-32-chars",
  ]) {
    test(`production refuses JWT_SECRET "${leaked.slice(0, 18)}…" committed to the repository`, () => {
      assert.ok(errorsFor({ ...PROD_BASE, JWT_SECRET: leaked }, "JWT_SECRET").length > 0);
    });
  }

  test("production refuses a CRON_SECRET committed to the docs", () => {
    const env = { ...PROD_BASE, CRON_SECRET: "7f8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f" };
    assert.ok(errorsFor(env, "CRON_SECRET").length > 0);
  });

  test("development does not require CRON_SECRET", () => {
    const env = { ...PROD_BASE, NODE_ENV: "development", CRON_SECRET: undefined };
    assert.equal(validateServerEnv(env, { strict: true }).valid, true);
  });

  test("the summary does not report a cron secret when only JWT_SECRET is set", () => {
    const env = { ...PROD_BASE, NODE_ENV: "development", CRON_SECRET: undefined };
    assert.equal(validateServerEnv(env, { strict: true }).summary.hasCronSecret, false);
  });
});

describe("cron secret resolution and transport", () => {
  let restoreConnection: () => void;
  const saved = { CRON_SECRET: process.env.CRON_SECRET, JWT_SECRET: process.env.JWT_SECRET };
  const SECRET = "test-cron-secret-0123456789abcdef";

  beforeEach(() => {
    restoreConnection = useFakeConnection();
    process.env.CRON_SECRET = SECRET;
  });
  afterEach(() => {
    restoreConnection();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  test("the cron secret never falls back to JWT_SECRET", () => {
    delete process.env.CRON_SECRET;
    process.env.JWT_SECRET = "jwt-only-secret-0123456789";
    assert.equal(getCronSecret(), null);
  });

  test("authorizeCronOrAdmin accepts the secret in the Authorization header", async () => {
    const result = await authorizeCronOrAdmin(
      new NextRequest("http://localhost/api/cron/email-outbox", {
        headers: { authorization: `Bearer ${SECRET}` },
      })
    );
    assert.equal(result.authorized, true);
  });

  test("authorizeCronOrAdmin refuses the secret in ?secret=", async () => {
    const result = await authorizeCronOrAdmin(
      new NextRequest(`http://localhost/api/cron/email-outbox?secret=${SECRET}`)
    );
    assert.equal(result.authorized, false);
  });

  test("courier sync refuses ?secret=", async () => {
    const res = await courierSyncRoute.GET(
      new NextRequest(`http://localhost/api/cron/courier-sync?secret=${SECRET}`)
    );
    assert.equal(res.status, 401);
  });

  test("meta sync refuses ?secret=", async () => {
    const res = await metaSyncRoute.GET(
      new NextRequest(`http://localhost/api/cron/meta-sync?secret=${SECRET}`)
    );
    assert.equal(res.status, 401);
  });

  test("payment reconcile refuses ?key=", async () => {
    const res = await reconcileRoute.GET(
      new NextRequest(`http://localhost/api/payments/reconcile?dryRun=1&key=${SECRET}`)
    );
    assert.equal(res.status, 401);
  });

  test("legacy payment reconcile refuses ?secret=", async (t) => {
    t.mock.method(RateLimitBucket, "findOneAndUpdate", () => query({ count: 1 }));
    t.mock.method(RateLimitBucket, "findOne", () => query(null));
    const res = await legacyReconcileRoute.GET(
      new NextRequest(`http://localhost/api/payment/sslcommerz/reconcile?dryRun=1&secret=${SECRET}`)
    );
    assert.equal(res.status, 401);
  });
});
