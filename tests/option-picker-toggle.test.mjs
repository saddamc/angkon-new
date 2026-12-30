import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const view = readFileSync(
  new URL("../src/components/product/product-details-view.tsx", import.meta.url),
  "utf8"
);

test("clicking the chosen colour or size again removes the choice", () => {
  assert.match(view, /setColor\(isSelected \? "" : col\)/);
  assert.match(view, /setSize\(isSelected \? "" : opt\)/);
});
