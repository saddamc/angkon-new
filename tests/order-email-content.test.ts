import test from "node:test";
import assert from "node:assert/strict";
import {
  getCustomerOrderEmailHtml,
  getAdminOrderEmailHtml,
  type EmailOrderData,
} from "../src/server/email/templates.ts";
import { getPaymentInvoiceEmailHtml } from "../src/server/email/invoice-email.ts";
import { BUSINESS_IDENTITY } from "../src/server/email/business-identity.ts";

function makeOrder(paymentMethod: string): EmailOrderData {
  return {
    orderNumber: "ANG-261211-0002",
    customer: {
      fullName: "Test Customer",
      email: "test@example.com",
      phone: "01712345678",
      address: "House 12, Road 4, Banani",
      district: "Dhaka",
    },
    items: [{ productId: 1, name: "Royal Jamdani Saree", price: 4500, quantity: 1, size: "Free Size" }],
    subtotal: 4500,
    shippingFee: 80,
    total: 4580,
    paymentMethod,
  };
}

test("unpaid online order email does not claim the order is confirmed", () => {
  const html = getCustomerOrderEmailHtml(makeOrder("sslcommerz"));
  assert.ok(html.includes("PAYMENT PENDING"));
  assert.ok(html.includes("confirmed as soon as your online payment is verified"));
  assert.ok(!html.includes("ORDER CONFIRMED"));
  assert.ok(!html.includes("preparing your collection items for dispatch"));
});

test("COD order email still confirms the order", () => {
  const html = getCustomerOrderEmailHtml(makeOrder("cod"));
  assert.ok(html.includes("ORDER CONFIRMED"));
  assert.ok(!html.includes("PAYMENT PENDING"));
});

test("customer emails carry the trade license and registered office", () => {
  for (const html of [getCustomerOrderEmailHtml(makeOrder("cod")), getCustomerOrderEmailHtml(makeOrder("sslcommerz"))]) {
    assert.ok(!html.includes(BUSINESS_IDENTITY.tradeLicenseNo), "trade license is not printed in emails");
    assert.ok(!html.includes(BUSINESS_IDENTITY.registeredAddress), "registered office is not printed in emails");
  }
});

test("admin alert is phone-sized, flex-free and links to the order", () => {
  const html = getAdminOrderEmailHtml(makeOrder("cod"), {
    adminOrderUrl: "https://www.angkon.net/admin/orders/ANG-261211-0002",
  });
  assert.ok(html.includes('name="viewport"'));
  assert.ok(!html.includes("display: flex"), "Gmail drops flexbox");
  assert.ok(html.includes('href="https://www.angkon.net/admin/orders/ANG-261211-0002"'));
  assert.ok(html.includes("Total To Collect:"));
});

test("admin alert for an unpaid online order warns not to ship", () => {
  const html = getAdminOrderEmailHtml(makeOrder("sslcommerz"));
  assert.ok(html.includes("Online payment not verified yet"));
  assert.ok(!html.includes("Total To Collect:"));
  assert.ok(!html.includes("Open Order in Admin"), "no link without a URL");
});

test("admin link only accepts http(s) URLs", () => {
  const html = getAdminOrderEmailHtml(makeOrder("cod"), { adminOrderUrl: "javascript:alert(1)" });
  assert.ok(!html.includes("javascript:alert"));
});

test("paid invoice email stacks on phones, wraps IDs and carries legal details", () => {
  const html = getPaymentInvoiceEmailHtml({
    order: { ...makeOrder("sslcommerz"), paidAt: "2026-12-11T10:12:30.614Z" },
    payment: {
      tranId: "ANG-261211-0002-P1",
      valId: "261211101128wJLwOQYJ1lsx3dU",
      bankTranId: "261211101128USBtCkVzHI1gkZW",
      cardType: "BKASH-BKash",
      amount: 4580,
      paidAt: "2026-12-11T10:12:30.614Z",
    },
  } as Parameters<typeof getPaymentInvoiceEmailHtml>[0]);
  assert.ok(html.includes("@media only screen and (max-width: 560px)"));
  assert.ok(html.includes('class="inv-stack"'));
  assert.ok(html.includes("word-break: break-all"));
  assert.ok(!html.includes(BUSINESS_IDENTITY.tradeLicenseNo), "trade license is not printed in emails");
  assert.ok(!html.includes(BUSINESS_IDENTITY.registeredAddress), "registered office is not printed in emails");
  assert.ok(!/font-size:\s*(10|11)px/.test(html), "no text smaller than 12px");
});

test("payment review alert explains received money correctly and never says 'not verified'", async () => {
  const { getPaymentReviewAdminEmailHtml, getPaymentReviewSubject } = await import("../src/server/email/templates.ts");
  const html = getPaymentReviewAdminEmailHtml({
    order: { ...makeOrder("sslcommerz"), orderStatus: "cancelled", paymentStatus: "cancelled" },
    reason: "paid_on_closed_order",
    payment: { tranId: "ANG-261211-0002-P1", valId: "VAL-1", bankTranId: "BANK-1", amount: 4580 },
    adminOrderUrl: "https://www.angkon.net/admin/orders/ANG-261211-0002",
  });
  assert.ok(html.includes("Money received on a closed order"));
  assert.ok(html.includes("ANG-261211-0002-P1"));
  assert.ok(html.includes('name="viewport"'));
  assert.ok(!html.includes("Online payment not verified yet"));
  assert.ok(!html.includes("awaiting payment"));
  assert.ok(html.trim().startsWith("<!DOCTYPE html>"));
  assert.equal(
    getPaymentReviewSubject("ANG-261211-0002", "paid_on_closed_order"),
    "[Action required] Payment review #ANG-261211-0002 - Money received on a closed order",
  );
  assert.ok(!getPaymentReviewSubject("X", "reconciliation_escalated").includes("_"));
});
