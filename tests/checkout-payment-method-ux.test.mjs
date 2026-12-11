/**
 * Checkout payment-method UX: Cash on Delivery is the default, online payment
 * availability comes from the server, unavailable online payment cannot be
 * selected, the options are keyboard-accessible, the summary shows delivery and
 * payment charges, and nothing claims payment before the server verifies it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const hook = read("src/app/checkout/_hooks/use-checkout-flow.ts");
const page = read("src/app/checkout/page.tsx");
const card = read("src/app/checkout/_components/payment-delivery-methods-card.tsx");
const summary = read("src/app/checkout/_components/startech-order-summary.tsx");
const configRoute = read("src/app/api/checkout/config/route.ts");

test("Cash on Delivery is the default payment method", () => {
  assert.ok(hook.includes('useState<CheckoutPaymentMethod>("cod")'));
});

test("online availability comes from the server config, never a frontend flag", () => {
  assert.ok(configRoute.includes("const onlinePaymentAvailable = isOnlinePaymentAvailableForEnvironment();"));
  assert.ok(page.includes("flow.checkoutConfig?.onlinePaymentAvailable === true"));
  assert.ok(page.includes("availabilityLoading={!flow.checkoutConfig}"));
  // If the config cannot be loaded, online payment is treated as unavailable.
  assert.match(hook, /return \{\s*requireEmailVerification: false,[\s\S]*?onlinePaymentAvailable: false,/);
});

test("unavailable or still-loading online payment cannot be selected", () => {
  assert.ok(card.includes("const onlineSelectable = onlinePaymentAvailable && !availabilityLoading;"));
  assert.ok(card.includes("disabled={!onlineSelectable}"));
  assert.ok(card.includes("if (!onlineSelectable) return;"));
  assert.ok(card.includes(': "Unavailable"'));
  assert.ok(card.includes("Not available right now. Please choose Cash on Delivery."));
  // While loading, the page does not claim online payment is unavailable.
  assert.ok(card.includes("{!availabilityLoading && !onlinePaymentAvailable && ("));
  assert.ok(card.includes("Checking whether online payment is available…"));
});

test("both options stay visible as native radios in a labelled fieldset", () => {
  assert.ok(card.includes('<legend className="sr-only">Choose a payment method</legend>'));
  assert.equal((card.match(/<PaymentOptionCard\b/g) || []).length, 2);
  assert.ok(card.includes('type="radio"'));
  assert.ok(card.includes('name="checkout_payment_method"'));
  assert.ok(card.includes("aria-describedby={descriptionId}"));
  assert.ok(card.includes("has-[:focus-visible]:ring-2"), "keyboard focus is visible");
  assert.ok(!card.includes("opacity-60"), "disabled option keeps readable contrast");
});

test("nothing promises instant confirmation or payment before verification", () => {
  assert.ok(!card.includes("Instant Confirmation"));
  assert.ok(card.includes("Your order is confirmed as soon as the payment is verified."));
  assert.ok(summary.includes("Your order is confirmed only after we verify the payment."));
});

test("no payment fee is shown on the COD card or as a summary row", () => {
  assert.ok(!card.includes('badge="No extra charge"'), "COD card carries no badge");
  assert.ok(!summary.includes("Cash on Delivery charge:"));
  assert.ok(!summary.includes("Online payment charge:"));
  assert.ok(page.includes("paymentMethod={flow.checkoutStep === 2 ? activePaymentMethod : undefined}"));
  assert.ok(summary.includes("Home Delivery:"));
  assert.ok(summary.includes("in cash to the delivery agent when your order arrives."));
});

test("order creation and validation paths are unchanged", () => {
  assert.ok(hook.includes("paymentMethod: activePaymentMethod"));
  assert.ok(hook.includes("Never attempt to initiate online payment when server configuration disallows it."));
  assert.ok(hook.includes("window.location.assign(result.gatewayUrl)"));
});

test("Cash on Delivery is listed first, Online Payment second", () => {
  const cod = card.indexOf('value="cod"');
  const online = card.indexOf('value="sslcommerz"');
  assert.ok(cod > 0 && online > cod);
});

test("payment logos: only server-listed methods, as labelled brand tiles", () => {
  const marks = read("src/app/checkout/_components/payment-brand-marks.tsx");
  assert.ok(card.includes("<PaymentBrandMarks channels={channels} />"));
  assert.ok(card.includes("onlinePaymentAvailable ? supportedOnlineChannels : []"), "hidden when online payment is off");
  assert.ok(marks.includes("if (cards.length + wallets.length === 0) return null;"));
  for (const name of ["Visa", "Mastercard", "American Express", "bKash", "Nagad", "Rocket", "Upay"]) {
    assert.ok(marks.includes(`"${name}"`), name);
  }
  assert.ok(marks.includes('aria-label="Accepted cards"'));
  assert.ok(marks.includes('aria-label="Accepted mobile banking"'));
  assert.ok(marks.includes('<span className="sr-only">{NAMES[channel]}</span>'));
});

test("payment logos setting is documented in both env templates", () => {
  assert.match(read(".env.example"), /^SSLCOMMERZ_SUPPORTED_CHANNELS=/m);
  assert.match(read("deploy/production.env.example"), /^SSLCOMMERZ_SUPPORTED_CHANNELS=/m);
});
