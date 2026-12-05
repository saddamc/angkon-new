/**
 * The Settings "Test Dataset Health" and "Test & Verify Catalog Access" buttons
 * ask Meta for real. Network calls are replaced with fakes; nothing leaves the process.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  orderedTokens,
  testCatalogConnection,
  testDatasetConnection,
} from "../../src/server/meta/settings/connection-tests.ts";
import type { CatalogApiVerificationResult } from "../../src/server/meta/catalog/types.ts";

const DATASET_ID = "100000000000001";
const CATALOG_ID = "200000000000002";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function fakeFetch(handler: (url: string, token: string) => Response) {
  const calls: Array<{ url: string; token: string }> = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const token = String((init?.headers as Record<string, string>)?.Authorization || "").replace("Bearer ", "");
    calls.push({ url, token });
    return handler(url, token);
  }) as typeof fetch;
  return { fn, calls };
}

test("orderedTokens drops blanks and repeats, keeping order", () => {
  assert.deepEqual(orderedTokens(" a ", "", undefined, "b", "a", null), ["a", "b"]);
});

test("dataset: reports what Meta returned, with the real last event time", async () => {
  const { fn, calls } = fakeFetch(() =>
    jsonResponse(200, { id: DATASET_ID, name: "Shop dataset", last_fired_time: "2026-12-05T10:00:00+0000" })
  );
  const result = await testDatasetConnection({ datasetId: DATASET_ID, tokens: ["capi-token"], fetchFn: fn });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.status, "Verified");
  assert.match(result.message, /Shop dataset/);
  assert.match(result.message, /2026-12-05T10:00:00\+0000/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes(`/${DATASET_ID}?fields=`));
  assert.ok(!calls[0].url.includes("capi-token"), "the token stays out of the URL");
});

test("dataset: a dataset with no events is not called Verified", async () => {
  const { fn } = fakeFetch(() => jsonResponse(200, { id: DATASET_ID }));
  const result = await testDatasetConnection({ datasetId: DATASET_ID, tokens: ["t"], fetchFn: fn });
  assert.equal(result.ok && result.status, "No events yet");
});

test("dataset: an unavailable dataset fails", async () => {
  const { fn } = fakeFetch(() => jsonResponse(200, { id: DATASET_ID, is_unavailable: true }));
  const result = await testDatasetConnection({ datasetId: DATASET_ID, tokens: ["t"], fetchFn: fn });
  assert.equal(result.ok, false);
});

test("dataset: falls back to the next token when the first lacks permission", async () => {
  const { fn, calls } = fakeFetch((_url, token) =>
    token === "first"
      ? jsonResponse(403, { error: { message: "no perm", code: 200 } })
      : jsonResponse(200, { id: DATASET_ID, last_fired_time: "2026-12-05T10:00:00+0000" })
  );
  const result = await testDatasetConnection({ datasetId: DATASET_ID, tokens: ["first", "second"], fetchFn: fn });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map((c) => c.token), ["first", "second"]);
});

test("dataset: an expired token is reported as such, with Meta's trace id", async () => {
  const { fn } = fakeFetch(() =>
    jsonResponse(400, { error: { message: "Session has expired", code: 190, fbtrace_id: "TRACE1" } })
  );
  const result = await testDatasetConnection({ datasetId: DATASET_ID, tokens: ["t"], fetchFn: fn });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.error, /invalid or expired/);
  assert.match(result.error, /TRACE1/);
});

test("dataset: no ID, a bad ID or no token never calls Meta", async () => {
  const { fn, calls } = fakeFetch(() => jsonResponse(200, {}));
  for (const [datasetId, tokens] of [["", ["t"]], ["12ab", ["t"]], [DATASET_ID, []]] as const) {
    const result = await testDatasetConnection({ datasetId, tokens: [...tokens], fetchFn: fn });
    assert.equal(result.ok, false);
  }
  assert.equal(calls.length, 0);
});

function fakeVerify(byToken: Record<string, Partial<CatalogApiVerificationResult>>) {
  const seen: string[] = [];
  const verify = async (catalogId: string, token: string): Promise<CatalogApiVerificationResult> => {
    seen.push(token);
    return { ok: false, catalogId, checkedAt: "now", ...byToken[token] };
  };
  return { verify, seen };
}

test("catalog: compares Meta's product count with the store feed", async () => {
  const { verify } = fakeVerify({ t: { ok: true, catalogName: "Shop", productCount: 16 } });
  const result = await testCatalogConnection({ catalogId: CATALOG_ID, tokens: ["t"], localProductCount: 20, verify });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.match(result.message, /Meta holds 16 products; the store feed has 20/);
  assert.equal(result.details.metaProductCount, 16);
});

test("catalog: tries the Marketing token when the catalog token is refused", async () => {
  const { verify, seen } = fakeVerify({
    catalogToken: { error: "no access", fbtraceId: "T2" },
    marketingToken: { ok: true, productCount: 20 },
  });
  const result = await testCatalogConnection({
    catalogId: CATALOG_ID,
    tokens: ["catalogToken", "marketingToken"],
    localProductCount: 20,
    verify,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(seen, ["catalogToken", "marketingToken"]);
});

test("catalog: Meta's refusal is returned as a failure, never Verified", async () => {
  const { verify } = fakeVerify({ t: { error: "Unsupported get request", fbtraceId: "T3" } });
  const result = await testCatalogConnection({ catalogId: CATALOG_ID, tokens: ["t"], localProductCount: 20, verify });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.match(result.error, /Unsupported get request.*T3/);
});

test("catalog: no ID or no token never calls Meta", async () => {
  const { verify, seen } = fakeVerify({});
  assert.equal((await testCatalogConnection({ catalogId: "", tokens: ["t"], localProductCount: 1, verify })).ok, false);
  assert.equal((await testCatalogConnection({ catalogId: CATALOG_ID, tokens: [], localProductCount: 1, verify })).ok, false);
  assert.equal(seen.length, 0);
});

test("the Settings service no longer fakes these tests", () => {
  const hub = readFileSync(new URL("../../src/server/meta/settings/settings-hub.service.ts", import.meta.url), "utf8");
  assert.ok(!hub.includes("Date.now() - start + 42"), "no added latency");
  assert.ok(!hub.includes("Date.now() - start + 28"), "no added latency");
  assert.ok(!hub.includes('|| "1304551066085265"'), "no fallback dataset ID in the dataset test");
  assert.ok(!hub.includes('|| "1112170671558899"'), "no fallback catalog ID");
  assert.ok(hub.includes("testDatasetConnection({"));
  assert.ok(hub.includes("testCatalogConnection({"));
  assert.ok(hub.includes("if (!verifyRes.ok)"), "save-and-verify reports Meta's refusal");
});
