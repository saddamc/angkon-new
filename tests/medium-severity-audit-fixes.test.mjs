import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("body overflow uses clip so sticky headers keep working", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /body\s*\{\s*overflow-x:\s*clip;/);
  assert.doesNotMatch(css, /max-width:\s*100vw/);
});

test("page transition never hides server-rendered content at opacity 0", () => {
  assert.doesNotMatch(read("src/components/layout/page-transition.tsx"), /opacity:\s*0\b/);
});

test("search page caps and normalises the q param", () => {
  const src = read("src/app/search/page.tsx");
  assert.match(src, /Array\.isArray\(rawQ\)/);
  assert.match(src, /slice\(0, MAX_QUERY_LENGTH\)/);
});

test("pixel endpoint rate limits and enforces body size on real bytes", () => {
  const src = read("src/app/api/pixel/events/route.ts");
  assert.match(src, /rateLimitProgressive\(`pixel-events:ip:/);
  assert.match(src, /rawBody\.length > 16384/);
});

test("admin create-order modal only sends an explicit shipping override", () => {
  const src = read("src/app/admin/orders/_components/create-order-modal.tsx");
  assert.match(src, /shippingOverride\.trim\(\) !== ""\s*\?\s*\{\s*shippingFee: effectiveShippingFee/);
});

test("courier settings cannot be saved before a successful load", () => {
  const src = read("src/app/admin/settings/courier-settings.tsx");
  assert.match(src, /if \(!loaded\)/);
  assert.match(src, /disabled=\{saving \|\| !loaded\}/);
});

test("orders hook ignores stale responses and resets page on search", () => {
  const src = read("src/app/admin/orders/_hooks/use-admin-orders.ts");
  assert.match(src, /seq !== loadSeq\.current/);
  assert.match(src, /setPage\(1\);\s*void load\(filterStatus, false, courierFilter, 1, \{ search: searchQuery \}\)/);
});

test("seed script requires explicit confirmation", () => {
  const src = read("scripts/seed-mongodb.mjs");
  assert.match(src, /--confirm/);
  assert.match(src, /NODE_ENV === "production"/);
});
