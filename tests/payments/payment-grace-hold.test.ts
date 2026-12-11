/**
 * Failed, cancelled and expired payments keep the order open for the grace
 * period (holdForGrace) instead of closing it at once. Only the grace job closes it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f: string) => fs.readFileSync(f, "utf8");

test("every payment-failure path holds the order for the grace period", () => {
  const files = [
    "src/server/payments/services/process-failure.ts",
    "src/server/payments/services/process-cancellation.ts",
    "src/server/payments/services/process-ipn.ts",
    "src/server/payments/services/finalize-payment.ts",
    "src/server/payments/services/reconcile-payment.ts",
  ];
  for (const file of files) {
    const src = read(file);
    const calls = src.split("OrderPaymentRepository.markOrderPaymentFailed({").length - 1;
    const held = src.split("holdForGrace: true").length - 1;
    assert.ok(calls > 0, `${file} closes orders`);
    assert.equal(held, calls, `${file}: every markOrderPaymentFailed call must pass holdForGrace`);
  }
});

test("only the grace job closes the order and releases stock", () => {
  const job = read("src/server/payments/services/cancel-unpaid-orders.ts");
  assert.ok(job.includes("markOrderPaymentFailed({"));
  assert.ok(!job.includes("holdForGrace"));
  // Scans open orders, not the payment attempt history.
  assert.ok(job.includes("Order.find({"));
  assert.ok(!job.includes("PaymentAttempt.find("));
});

test("held order keeps its stock and gets its payment status reset on retry", () => {
  const repo = read("src/server/payments/repositories/order-payment.repository.ts");
  const holdBlock = repo.slice(repo.indexOf("if (args.holdForGrace)"), repo.indexOf("return;", repo.indexOf("if (args.holdForGrace)")));
  assert.ok(!holdBlock.includes("releaseStockForOrder"));
  assert.ok(!holdBlock.includes("orderStatus: nextOrderStatus"));
  assert.ok(repo.includes("heldForGrace"));
});

test("switching a held order to COD clears the failed/cancelled online status", () => {
  const svc = read("src/server/orders/services/order-cod-fallback.service.ts");
  assert.ok(svc.includes('["pending", "failed", "cancelled"].includes(String(order.paymentStatus))'));
  assert.ok(svc.includes('order.paymentStatus = "unpaid"'));
});

test("customer can retry payment on a held order after cancelling at the gateway", async () => {
  const { buildCustomerOrderPresentation } = await import("../../src/lib/account-order-view.ts");
  const view = buildCustomerOrderPresentation({
    orderStatus: "pending",
    paymentStatus: "cancelled",
    total: 1500,
    paidAmount: 0,
    isOnlinePayment: true,
  } as Parameters<typeof buildCustomerOrderPresentation>[0]);
  assert.equal(view.canPayNow, true);
  assert.equal(view.statusPill.label, "Awaiting Payment");
  assert.equal(view.paymentCaption, "Payment cancelled");

  const closed = buildCustomerOrderPresentation({
    orderStatus: "cancelled",
    paymentStatus: "cancelled",
    total: 1500,
    paidAmount: 0,
    isOnlinePayment: true,
  } as Parameters<typeof buildCustomerOrderPresentation>[0]);
  assert.equal(closed.canPayNow, false);
});
