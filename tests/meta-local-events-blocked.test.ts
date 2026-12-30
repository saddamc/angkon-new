/**
 * A local copy (next dev) uses the live database, so it must not send Meta
 * events or write them to the event log. Tests and production are unchanged.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("server events from a development copy are neither logged nor sent", async (t) => {
  const { MetaEventLog } = await import("../src/models/MetaEventLog.ts");
  const create = t.mock.method(MetaEventLog, "create", async () => {
    throw new Error("must not write");
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("must not call Meta");
  });
  const env = process.env as Record<string, string | undefined>;
  const previous = env.NODE_ENV;
  env.NODE_ENV = "development";
  try {
    const { sendMetaCapiEvent } = await import("../src/server/meta/capi/event-dispatcher.ts");
    const result = await sendMetaCapiEvent({
      eventName: "Purchase",
      eventId: "evt_local_1",
      eventSourceUrl: "http://localhost:3000/checkout",
    } as Parameters<typeof sendMetaCapiEvent>[0]);
    assert.equal(result.status, "silenced");
    assert.equal(result.success, false);
    assert.equal(result.logId, undefined);
  } finally {
    env.NODE_ENV = previous;
  }
  assert.equal(create.mock.callCount(), 0);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("the dispatcher only blocks development, and lets tagged test events through", () => {
  const src = read("src/server/meta/capi/event-dispatcher.ts");
  assert.ok(src.includes('if (getAppEnvironment() === "development" && !event.testEventCode) {'));
  const gate = src.indexOf('getAppEnvironment() === "development" && !event.testEventCode');
  const ledger = src.indexOf("await queueMetaEventInLedger(event, \"server\", safeTenant)");
  assert.ok(gate > 0 && gate < ledger, "the check runs before the event is logged");
});

test("browser events from a development copy are not stored", () => {
  const route = read("src/app/api/pixel/events/route.ts");
  const gate = route.indexOf('if (getAppEnvironment() === "development") {');
  assert.ok(gate > 0);
  assert.ok(gate < route.indexOf("await MetaEventLog."), "returns before anything is stored");
  assert.ok(route.includes('reason: "development"'));
});

test("the Meta pixel loads only on the live site", () => {
  const layout = read("src/app/layout.tsx");
  assert.ok(layout.includes("{isProductionEnvironment() && <FacebookPixel initialConfig={toPublicPixelConfig(pixelSettings)} />}"));
});
