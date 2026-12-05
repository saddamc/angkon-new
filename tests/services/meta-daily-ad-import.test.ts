/**
 * Daily ad spend import: the step the daily Meta sync runs so the Overview's
 * ad spend no longer depends on an admin pressing "Sync Insights".
 * No database and no Meta call: the import job runner is a fake.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DAILY_AD_IMPORT_DAYS,
  dailyAdImportRange,
  runDailyAdSpendImport,
} from "../../src/server/meta/marketing/daily-ad-import.ts";

const NOW = new Date("2026-12-05T11:00:00.000Z");
const CONFIGURED = { adAccountId: "act_123", accessToken: "token-value" };

function fakeRunner(job: Record<string, unknown> | Error) {
  const calls: unknown[] = [];
  const runImport = async (options: unknown) => {
    calls.push(options);
    if (job instanceof Error) throw job;
    return job as never;
  };
  return { calls, runImport };
}

test("the window is the last 30 days, today included", () => {
  assert.equal(DAILY_AD_IMPORT_DAYS, 30);
  assert.deepEqual(dailyAdImportRange(NOW), { since: "2026-11-06", until: "2026-12-05" });
});

test("imports campaign-level spend for the window and reports the totals", async () => {
  const { calls, runImport } = fakeRunner({
    jobId: "job_1",
    status: "completed",
    totalRecords: 76,
    totalSpend: 184.92,
  });

  const result = await runDailyAdSpendImport({
    tenantId: "angkon-main",
    settings: CONFIGURED,
    runImport,
    now: NOW,
  });

  assert.deepEqual(calls, [
    { since: "2026-11-06", until: "2026-12-05", level: "campaign", tenantId: "angkon-main" },
  ]);
  assert.equal(result.status, "imported");
  assert.equal(result.jobId, "job_1");
  assert.equal(result.records, 76);
  assert.equal(result.spend, 184.92);
  assert.equal(result.at, NOW.toISOString());
});

test("does nothing when the ad account or token is not set", async () => {
  for (const settings of [null, {}, { adAccountId: "act_123" }, { accessToken: "x" }, { adAccountId: " ", accessToken: " " }]) {
    const { calls, runImport } = fakeRunner({ jobId: "never", status: "completed" });
    const result = await runDailyAdSpendImport({ tenantId: "t", settings, runImport, now: NOW });
    assert.equal(result.status, "skipped_unconfigured");
    assert.equal(calls.length, 0);
  }
});

test("waits out an active Meta rate limit instead of calling Meta", async () => {
  const { calls, runImport } = fakeRunner({ jobId: "never", status: "completed" });
  const result = await runDailyAdSpendImport({
    tenantId: "t",
    settings: { ...CONFIGURED, rateLimitRegainAccessAt: "2026-12-05T12:00:00.000Z" },
    runImport,
    now: NOW,
  });
  assert.equal(result.status, "skipped_rate_limited");
  assert.equal(calls.length, 0);
});

test("an expired rate limit does not block the import", async () => {
  const { calls, runImport } = fakeRunner({ jobId: "job_2", status: "completed", totalRecords: 1, totalSpend: 1 });
  const result = await runDailyAdSpendImport({
    tenantId: "t",
    settings: { ...CONFIGURED, rateLimitRegainAccessAt: "2026-12-05T10:00:00.000Z" },
    runImport,
    now: NOW,
  });
  assert.equal(result.status, "imported");
  assert.equal(calls.length, 1);
});

test("a job paused by a rate limit is reported as paused", async () => {
  const { runImport } = fakeRunner({
    jobId: "job_3",
    status: "paused_rate_limit",
    totalRecords: 0,
    totalSpend: 0,
    errorMessage: "Rate limit 17 reached.",
  });
  const result = await runDailyAdSpendImport({ tenantId: "t", settings: CONFIGURED, runImport, now: NOW });
  assert.equal(result.status, "paused_rate_limit");
  assert.equal(result.error, "Rate limit 17 reached.");
});

test("a failed import is returned, not thrown, so the rest of the sync continues", async () => {
  const { runImport } = fakeRunner(new Error("Meta API unavailable"));
  const result = await runDailyAdSpendImport({ tenantId: "t", settings: CONFIGURED, runImport, now: NOW });
  assert.equal(result.status, "failed");
  assert.equal(result.error, "Meta API unavailable");
  assert.equal(result.since, "2026-11-06");
});

test("the daily Meta sync runs the import with the real job runner on the 'all' sync", () => {
  const source = readFileSync(new URL("../../src/server/jobs/meta-sync.ts", import.meta.url), "utf8");
  assert.match(source, /import \{ createAndRunAdImportJob \} from "@\/server\/meta\/marketing\/reporting"/);
  assert.match(
    source,
    /if \(syncType === "all"\) \{\s*snapshotData\.adSpendImport = await runDailyAdSpendImport\(\{\s*tenantId,\s*settings: marketingSettings,\s*runImport: createAndRunAdImportJob,/
  );
  // It must run before the EMQ step, which can return early on a permission error.
  assert.ok(source.indexOf("E. AD SPEND IMPORT") < source.indexOf("D. DATASET QUALITY"));
});
