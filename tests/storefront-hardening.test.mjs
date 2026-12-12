import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");

/** Returns the opening tag of every <select> in a source file. */
function selectTags(source) {
  return source.match(/<select\b[^>]*>/g) ?? [];
}

test("a11y: the storefront sort dropdowns have an accessible name", () => {
  for (const file of [
    "src/components/categories/CategoryGrid.tsx",
    "src/components/product/products-shell.tsx",
  ]) {
    const tags = selectTags(read(file));
    assert.ok(tags.length > 0, `${file} still has its sort <select>`);
    for (const tag of tags) {
      assert.match(tag, /aria-label="Sort products"/, `${file}: sort <select> needs aria-label`);
    }
  }
});

test("security: the app does not send the X-Powered-By: Next.js header", () => {
  const config = read("next.config.ts");
  assert.match(config, /poweredByHeader:\s*false/);
});

test("security: CSP and the other security headers are unchanged", () => {
  const config = read("next.config.ts");
  assert.ok(config.includes("Content-Security-Policy"));
  assert.ok(config.includes("Strict-Transport-Security"));
  assert.ok(config.includes('{ key: "X-Frame-Options", value: "DENY" }'));
});
