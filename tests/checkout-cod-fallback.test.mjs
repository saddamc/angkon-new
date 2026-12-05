/**
 * When SSLCOMMERZ refuses to start a payment, checkout switches the shopper to
 * Cash on Delivery with a plain message, and never shows the gateway's own text.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hook = readFileSync(new URL("../src/app/checkout/_hooks/use-checkout-flow.ts", import.meta.url), "utf8");

test("a refused payment switches checkout to Cash on Delivery", () => {
  const branch = hook.slice(hook.indexOf('if (result?.code === "PAYMENT_INIT_FAILED") {'));
  assert.ok(branch.length > 0, "PAYMENT_INIT_FAILED branch exists");
  const body = branch.slice(0, branch.indexOf("return;"));
  assert.ok(body.includes('setPaymentMethod("cod")'));
  assert.ok(body.includes("setSubmitError(ONLINE_PAYMENT_FALLBACK_MESSAGE)"));
  assert.ok(!body.includes("result?.error"), "gateway text is not shown");
});

test("the refused attempt's key is cleared so Cash on Delivery creates a fresh order", () => {
  const i = hook.indexOf('if (result?.code === "PAYMENT_INIT_FAILED" || result?.orderNumber)');
  const j = hook.indexOf('if (result?.code === "PAYMENT_INIT_FAILED") {');
  assert.ok(i >= 0 && j > i);
  assert.ok(hook.slice(i, j).includes("idempotencyKeyRef.current = null"));
});

test("an online order without a gateway link also falls back to Cash on Delivery", () => {
  const branch = hook.slice(hook.indexOf("if (isOnlineActive && !result.gatewayUrl) {"));
  const body = branch.slice(0, branch.indexOf("return;"));
  assert.ok(body.includes('setPaymentMethod("cod")'));
  assert.ok(body.includes("ONLINE_PAYMENT_FALLBACK_MESSAGE"));
});

test("the fallback message tells the shopper what to do next", () => {
  assert.match(hook, /ONLINE_PAYMENT_FALLBACK_MESSAGE =\s*"[^"]*Cash on Delivery[^"]*Place order[^"]*"/);
});
