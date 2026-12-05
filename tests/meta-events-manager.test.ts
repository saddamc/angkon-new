/**
 * Events Manager and Conversions API pages: diagnostics come only from loaded
 * data, the table filter never changes the totals, one menu item is highlighted
 * per tab, and no fixed IDs or sample figures stand in for real values.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildEventDiagnostics,
  QUEUE_BACKLOG_THRESHOLD,
  type EventDiagnosticsInput,
} from "../src/lib/meta/event-diagnostics.ts";
import { isRouteActive, META_NAV_GROUPS } from "../src/app/admin/meta/meta-nav.tsx";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const healthy: EventDiagnosticsInput = {
  pixelId: "123456789012345",
  hasCapiToken: true,
  settingsLoaded: true,
  delivery: { queued: 0, retrying: 0, failed: 0 },
  dedup: { pairedCount: 100, browserOnlyCount: 1, serverOnlyCount: 1 },
  emqStatus: "ready",
  emq: [{ eventName: "Purchase", score: 8.2 }],
  metaVolumesStatus: "ready",
};

test("diagnostics: a healthy setup reports nothing", () => {
  assert.deepEqual(buildEventDiagnostics(healthy), []);
});

test("diagnostics: nothing is reported before settings load", () => {
  assert.deepEqual(buildEventDiagnostics({ ...healthy, settingsLoaded: false, pixelId: "", hasCapiToken: false }), []);
});

test("diagnostics: each real problem is reported once, errors first", () => {
  const ids = buildEventDiagnostics({
    ...healthy,
    pixelId: "",
    hasCapiToken: false,
    delivery: { queued: QUEUE_BACKLOG_THRESHOLD, retrying: 1, failed: 3 },
    dedup: { pairedCount: 10, browserOnlyCount: 5, serverOnlyCount: 5 },
    emq: [{ eventName: "Purchase", score: 4.5 }, { eventName: "PageView", score: null }],
    metaVolumesStatus: "no-permission",
  }).map((d) => `${d.severity}:${d.id}`);
  assert.deepEqual(ids, [
    "error:no-dataset",
    "error:no-capi-token",
    "error:failed-deliveries",
    "warning:queue-backlog",
    "warning:low-match-quality",
    "warning:unpaired-events",
    "warning:no-insights-permission",
  ]);
});

test("diagnostics: the failed count and low scores appear in the text", () => {
  const [failed] = buildEventDiagnostics({ ...healthy, delivery: { queued: 0, retrying: 0, failed: 1 } });
  assert.equal(failed.title, "1 server event failed to reach Meta");
  const [low] = buildEventDiagnostics({ ...healthy, emq: [{ eventName: "AddToCart", score: 5.25 }] });
  assert.match(low.title, /AddToCart 5\.3/);
});

test("diagnostics: a small share of unpaired events is normal", () => {
  assert.deepEqual(buildEventDiagnostics({ ...healthy, dedup: { pairedCount: 96, browserOnlyCount: 2, serverOnlyCount: 2 } }), []);
});

test("diagnostics tab has no fixed warnings or sample figures", () => {
  const tab = read("src/app/admin/meta/events/_components/diagnostics-tab.tsx");
  assert.ok(tab.includes("diagnostics.map"));
  assert.ok(!tab.includes("11%"));
  assert.ok(!tab.includes("200 OK"));
  assert.ok(!/missing ip/i.test(tab));
});

test("events table filter narrows only the table, never the totals", () => {
  const page = read("src/app/admin/meta/events/page.tsx");
  assert.ok(page.includes("const allMetaEventsRows: MetaEventRow[] = useMemo"));
  assert.match(page, /const totalEventsCount = useMemo\(\(\) => \{\s*return allMetaEventsRows\.reduce/);
  assert.ok(page.includes("diagnosticsCount={diagnostics.length}"));
});

test("Meta menu: exactly one item is active on each Events tab", () => {
  const items = META_NAV_GROUPS.flatMap((g) => g.items);
  const active = (tab: string | null) =>
    items.filter((i) => isRouteActive("/admin/meta/events", i, tab)).map((i) => i.label);
  for (const tab of ["conversions-api", "integrations", "pixel"]) {
    assert.deepEqual(active(tab), ["Conversions API"], tab);
  }
  for (const tab of [null, "telemetry", "diagnostics", "history"]) {
    assert.deepEqual(active(tab), ["Events Manager"], String(tab));
  }
});

test("no fixed dataset or catalog IDs stand in for saved values", () => {
  for (const file of [
    "src/app/admin/meta/events/page.tsx",
    "src/app/admin/meta/events/_components/events-workspace-header.tsx",
    "src/app/admin/meta/events/_components/events-modals.tsx",
    "src/app/admin/meta/events/_components/events-settings-tab.tsx",
    "src/components/admin/meta/integrations-architecture-diagram.tsx",
    "src/components/admin/meta/diagnostics-review-modal.tsx",
    "src/app/admin/meta/settings/page.tsx",
    "src/app/admin/meta/catalog/page.tsx",
  ]) {
    const src = read(file);
    assert.ok(!src.includes("1304551066085265"), `${file}: fixed dataset ID`);
    assert.ok(!src.includes("1112170671558899"), `${file}: old catalog ID`);
  }
});

test("Overview and Conversions API show no sample figures", () => {
  const overview = read("src/app/admin/meta/events/_components/telemetry-tab.tsx");
  assert.ok(!overview.includes("1730553600"), "no sample event_time");
  assert.ok(!overview.includes("angkon_item_104"), "no sample product");
  assert.ok(!overview.includes("Active Shared event_id"));
  assert.ok(!overview.includes("Integrations</span>"), "no dead chart toggle");
  const diagram = read("src/components/admin/meta/integrations-architecture-diagram.tsx");
  assert.ok(!diagram.includes("?? 26"));
  assert.ok(!diagram.includes("?? 982"));
  assert.ok(!diagram.includes("catalogCount ?? 16"));
  assert.ok(!diagram.includes("16 live saree"));
  const header = read("src/app/admin/meta/events/_components/events-workspace-header.tsx");
  assert.ok(!header.includes("Meta Graph v22.0 Connected"));
  assert.ok(header.includes("diagnosticsCount > 0 ? diagnosticsCount : null"));
});
