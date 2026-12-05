/**
 * The admin Meta pages show what the data says: no invented Meta figures, one
 * time window per page, the real feed URL and schedule, the live DNS host, and
 * page-specific text. One test per fixed issue (2026-12-05 review).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { moneyAxisSymbol, plottedSpend, OVERVIEW_PERIOD_LABELS } from "../src/lib/meta/overview-figures.ts";
import {
  describeFeedSchedule,
  feedScheduleLocalTime,
  maskFeedKey,
} from "../src/lib/meta/catalog-feed-display.ts";
import { providerFromNameservers } from "../src/server/meta/domain/dns-provider.ts";
import { resolveTelemetrySinceDate, getAnalyticsPeriodRange } from "../src/server/meta/analytics-period.ts";
import { buildSettingsHealth } from "../src/components/admin/meta/settings-health.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// A made-up key: real feed keys never appear in this repository.
const FAKE_FEED_KEY = "testkey0000000000000000000000000";

// ── 1. Overview notice uses the real event count ───────────────────────────
test("1: the reconciliation notice counts events from the period, not a missing field", () => {
  const table = read("src/app/admin/meta/_components/meta-reconciliation-table.tsx");
  assert.ok(!table.includes("last30d"), "stats.last30d is never set by the API");
  assert.ok(table.includes("stats?.total"));
});

// ── 2. No invented Meta figures ─────────────────────────────────────────────
test("2: Meta-claimed revenue and ROAS are never invented", () => {
  const table = read("src/app/admin/meta/_components/meta-reconciliation-table.tsx");
  const hook = read("src/app/admin/meta/_hooks/use-meta-overview.ts");
  for (const [name, source] of [["table", table], ["csv export", hook]] as const) {
    assert.ok(!source.includes("* 1.12"), `${name}: a 12% uplift is not Meta's number`);
  }
  assert.ok(
    !hook.includes("(analyticsData.adSpend?.total || 0) * (analyticsData.adSpend?.blendedRoas"),
    "Meta revenue is not spend × store ROAS"
  );
  assert.ok(!table.includes("} Ad Spend`"), "the revenue row must not show ad spend");
  assert.ok(table.includes('href="/admin/meta/ads"'), "Meta-reported values link to Ads & Attribution");
});

// ── 3. Chart money axis ─────────────────────────────────────────────────────
test("3: USD spend is converted to BDT when it shares the revenue axis", () => {
  assert.equal(plottedSpend(14.5, { currency: "USD", bdtPerUnit: 120, sharesAxisWithRevenue: true }), 1740);
  assert.equal(plottedSpend(14.5, { currency: "USD", bdtPerUnit: 120, sharesAxisWithRevenue: false }), 14.5);
  assert.equal(plottedSpend(500, { currency: "BDT", bdtPerUnit: 120, sharesAxisWithRevenue: true }), 500);
  assert.equal(plottedSpend(5, { currency: "USD", sharesAxisWithRevenue: true }), 5, "no rate, no guess");
  assert.equal(plottedSpend(Number.NaN, { currency: "USD", bdtPerUnit: 120, sharesAxisWithRevenue: true }), 0);
});

test("3: the axis symbol is $ only when USD spend is the only money line", () => {
  assert.equal(moneyAxisSymbol({ revenueShown: false, spendShown: true, spendCurrency: "USD" }), "$");
  assert.equal(moneyAxisSymbol({ revenueShown: true, spendShown: true, spendCurrency: "USD" }), "৳");
  assert.equal(moneyAxisSymbol({ revenueShown: true, spendShown: false, spendCurrency: "USD" }), "৳");
  const chart = read("src/components/admin/meta/performance-chart.tsx");
  assert.ok(chart.includes('dataKey="spendPlot"'), "the chart draws the converted value");
  const kpi = read("src/app/admin/meta/_components/meta-kpi-section.tsx");
  assert.ok(kpi.includes("spendToBdtRate={analyticsData?.adSpend?.exchangeRate}"));
});

// ── 4. One window for every Overview number ─────────────────────────────────
test("4: the Overview fetches event counts for the selected period", () => {
  const hook = read("src/app/admin/meta/_hooks/use-meta-overview.ts");
  assert.ok(hook.includes("/api/admin/pixel/events?period=${period}"));
  assert.ok(!hook.includes('fetch("/api/admin/pixel/events", { credentials'), "no all-time event count");
});

test("4: a 30-day telemetry window matches the store analytics window", () => {
  const now = new Date("2026-12-05T11:00:00.000Z");
  assert.deepEqual(resolveTelemetrySinceDate("30d", undefined, now), getAnalyticsPeriodRange("30d", now).start);
  assert.equal(resolveTelemetrySinceDate("", undefined, now), undefined, "no period still means all time");
});

test("4: the funnel names the window and calls Purchases events, not orders", () => {
  const funnel = read("src/app/admin/meta/_components/meta-funnel-telemetry.tsx");
  assert.ok(!funnel.includes("28-Day Rolling Window"));
  assert.ok(!funnel.includes("Confirmed Orders"));
  assert.ok(funnel.includes("OVERVIEW_PERIOD_LABELS[analyticsPeriod]"));
  assert.equal(OVERVIEW_PERIOD_LABELS["30d"], "Last 30 days");
});

// ── 5. Last received time for rare events ───────────────────────────────────
test("5: last-received time comes from the whole ledger, not the recent sample", () => {
  const events = read("src/server/meta/pixel/events.ts");
  assert.ok(events.includes('lastSeen: { $max: "$createdAt" }'));
  assert.ok(events.includes("eventLastSeen,"));
  const route = read("src/app/api/admin/pixel/events/route.ts");
  assert.ok(route.includes("eventLastSeen: durable.eventLastSeen"));
  const page = read("src/app/admin/meta/events/page.tsx");
  assert.ok(page.includes("eventLastSeen[ledgerKey]"));
});

// ── 6. Catalog feed URL and schedule ────────────────────────────────────────
test("6: the feed key is masked for display", () => {
  assert.equal(
    maskFeedKey(`https://www.angkon.net/api/meta/catalog-feed?feed_key=${FAKE_FEED_KEY}`),
    "https://www.angkon.net/api/meta/catalog-feed?feed_key=testke••••"
  );
  assert.equal(maskFeedKey("https://shop.example.com/feed?a=1&key=abc"), "https://shop.example.com/feed?a=1&key=••••");
  assert.equal(maskFeedKey("https://www.angkon.net/api/meta/catalog"), "https://www.angkon.net/api/meta/catalog");
});

test("6: the schedule is stated in UTC with the matching Bangladesh time", () => {
  assert.equal(describeFeedSchedule({ interval: "DAILY", hour: 4, minute: 0 }), "Daily at 04:00 UTC (10:00 AM Bangladesh time)");
  assert.equal(describeFeedSchedule({ interval: "DAILY", hour: 12, minute: 30 }), "Daily at 12:30 UTC (06:30 PM Bangladesh time)");
  assert.equal(describeFeedSchedule({ interval: "DAILY", hour: 20, minute: 0 }), "Daily at 20:00 UTC (02:00 AM Bangladesh time)");
  assert.equal(describeFeedSchedule(undefined), "Daily at 04:00 UTC (10:00 AM Bangladesh time)");
  assert.equal(feedScheduleLocalTime({ hour: 18, minute: 0 }), "12:00 AM");
});

test("6: the catalog page shows the registered feed, not a URL that returns 404", () => {
  const page = read("src/app/admin/meta/catalog/page.tsx");
  assert.ok(!page.includes("catalog-feed.xml"), "/api/meta/catalog-feed.xml does not exist");
  assert.ok(!page.includes("04:00 AM BD Time"), "04:00 is UTC, which is 10:00 in Bangladesh");
  assert.ok(page.includes("metaConfig?.feedUrl || publicFeedUrl"));
  const hub = read("src/server/meta/settings/settings-hub.service.ts");
  assert.ok(hub.includes("maskFeedKey(registeredFeedUrl)"), "the feed key never leaves the server unmasked");
});

// ── 7. Settings names the missing piece ─────────────────────────────────────
test("7: Business Portfolio health names the missing App ID", () => {
  const items = buildSettingsHealth({
    general: { businessId: "100000000000001", appId: "", hasAppSecret: true, status: "Unavailable" },
  } as never);
  const general = items.find((item) => item.id === "general");
  assert.equal(general?.state, "partial");
  assert.equal(general?.detail, "App ID not set");
});

// ── 8. Settings describes the real deployment ───────────────────────────────
test("8: Settings no longer describes Vercel, serverless or never-run syncs", () => {
  const page = read("src/app/admin/meta/settings/page.tsx");
  assert.ok(!page.includes("Vercel Cron"));
  assert.ok(!page.includes("Atlas pool"));
  assert.ok(!page.includes("Every ${data?.sync.intervals.eventsReportingMinutes"), "there is no 10-minute sync");
  assert.ok(page.includes("Coolify scheduled task"));
});

// ── 9. Each page has its own description ────────────────────────────────────
test("9: Backup and Settings no longer reuse the Domain description", () => {
  const nav = read("src/app/admin/meta/meta-nav.tsx");
  assert.ok(nav.includes('activeItem.label === "Backup & Restore"'));
  assert.ok(nav.includes('activeItem.label === "Meta Suite Settings"'));
  const domainText = "Verify domain ownership and Aggregated Event Measurement (AEM) protocols for angkon.net.";
  assert.equal(nav.split(domainText).length - 1, 1, "only Domain Verification uses this text");
});

// ── 10. Live DNS host ───────────────────────────────────────────────────────
test("10: the DNS host is named from the live nameservers", () => {
  assert.equal(providerFromNameservers(["alberto.ns.cloudflare.com", "asa.ns.cloudflare.com"]), "Cloudflare");
  assert.equal(providerFromNameservers(["dns1.registrar-servers.com."]), "Namecheap");
  assert.equal(providerFromNameservers(["ns-1.awsdns-01.org"]), "Amazon Route 53");
  assert.equal(providerFromNameservers(["ns1.example-host.com"]), "example-host.com");
  assert.equal(providerFromNameservers([]), "Unknown");
  const route = read("src/app/api/admin/meta/domain-verification/check/route.ts");
  assert.ok(!route.includes('dnsProvider: "Namecheap"'));
  assert.ok(route.includes("providerFromNameservers(liveNameservers)"));
});

// ── 11. Product wording and counts ──────────────────────────────────────────
test("11: products are not called sarees and the count is not fixed at 16", () => {
  const matrix = read("src/components/admin/meta/product-performance-matrix.tsx");
  assert.ok(!/saree/i.test(matrix));
  const tools = read("src/app/admin/meta/_components/meta-tools-navigator.tsx");
  assert.ok(!tools.includes("16 Products"));
  const sync = read("src/server/jobs/meta-sync.ts");
  assert.ok(!sync.includes(": 16;") && !sync.includes("= 16;"), "no invented product count");
  assert.ok(sync.includes("Product.countDocuments(buildCatalogVisibilityFilter())"));
});

// ── 12. Add Event only where events are managed ─────────────────────────────
test("12: the Add Event button shows only on event pages", () => {
  const nav = read("src/app/admin/meta/meta-nav.tsx");
  assert.ok(
    nav.includes('(activeItem.label === "Events Manager" || activeItem.label === "Conversions API") && (')
  );
});
