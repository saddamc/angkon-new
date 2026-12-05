/**
 * The admin Integrations card reports SSLCOMMERZ from the last real live
 * attempt, not from the store ID format alone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { describeSslcommerzStatus } from "../src/server/payments/utils/describe-gateway-status.ts";

const base = { configured: true, live: true, liveReady: true, lastLive: null };

test("missing credentials are not configured", () => {
  assert.equal(describeSslcommerzStatus({ ...base, configured: false }).state, "not-configured");
});

test("sandbox mode says sandbox", () => {
  assert.equal(describeSslcommerzStatus({ ...base, live: false }).state, "sandbox");
});

test("live mode with a test store ID is an error", () => {
  assert.equal(describeSslcommerzStatus({ ...base, liveReady: false }).state, "error");
});

test("live keys never tried are not called verified", () => {
  const s = describeSslcommerzStatus(base);
  assert.equal(s.state, "live");
  assert.match(s.detail, /no live payment tried yet/);
  assert.doesNotMatch(s.detail, /verified/i);
});

test("a refused last live payment is an error with SSLCOMMERZ's reason", () => {
  const s = describeSslcommerzStatus({
    ...base,
    lastLive: { ok: false, at: "2026-12-04T20:25:00Z", reason: "Store Credential Error Or Store is De-active" },
  });
  assert.equal(s.state, "error");
  assert.match(s.detail, /refused the last live payment \(5 Dec\): Store Credential Error/);
});

test("a started last live payment is working", () => {
  const s = describeSslcommerzStatus({ ...base, lastLive: { ok: true, at: "2026-12-04T10:00:00Z" } });
  assert.equal(s.state, "live");
  assert.match(s.detail, /^Working: last live payment started 4 Dec/);
});
