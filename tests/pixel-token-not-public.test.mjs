import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* Secret Meta tokens must never reach the page source. */

const { toPublicPixelConfig } = await import("../src/lib/meta/public-pixel-config.ts");

test("access tokens are not passed to the browser", () => {
  const out = toPublicPixelConfig({
    enabled: true,
    pixelId: "123456789",
    capiAccessToken: "secret-capi",
    marketingApiAccessToken: "secret-marketing",
  });
  assert.equal(out.pixelId, "123456789");
  assert.ok(!JSON.stringify(out).includes("secret"));
});

test("the layout hands the pixel only the public settings", () => {
  const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
  assert.match(layout, /<FacebookPixel initialConfig=\{toPublicPixelConfig\(pixelSettings\)\}/);
});
