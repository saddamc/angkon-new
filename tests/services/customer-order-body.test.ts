/**
 * POST /api/orders input checks (audit H-7). The body the current checkout
 * sends still passes; wrong types, oversized text, too many items and unsafe
 * image URLs are refused with 400 before any database or rate-limit work.
 * Nothing contacts a database.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { customerOrderBodySchema } from "../../src/server/orders/schemas/customer-order.schema.ts";
import * as ordersRoute from "../../src/app/api/orders/route.ts";

/** What use-checkout-flow.ts sends today. */
function checkoutBody(extra: Record<string, unknown> = {}) {
  return {
    fullName: "Rahim Uddin",
    address: "House 12, Road 5, Dhanmondi",
    city: "Dhanmondi",
    district: "Dhaka",
    postalCode: "1205",
    phone: "01712345678",
    email: "rahim@example.com",
    orderNotes: "",
    paymentMethod: "cod",
    policyAccepted: true,
    policyVersion: "2026.1",
    promoCode: "",
    discount: 0,
    testEventCode: undefined,
    fbp: "fb.1.1700000000000.123456789",
    fbc: "fb.1.1700000000000.AbCdEf",
    items: [
      {
        productId: 101,
        name: "Silk Saree",
        size: "",
        color: "Red",
        quantity: 1,
        price: 4500,
        image: "https://res.cloudinary.com/demo/image/upload/v1/angkon/saree.jpg",
        slug: "silk-saree",
      },
    ],
    productIds: [101],
    ...extra,
  };
}

async function post(body: unknown) {
  const res = await ordersRoute.POST(
    new NextRequest("http://localhost/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return { status: res.status, data: await res.json() };
}

describe("checkout order body", () => {
  test("the body the checkout sends is accepted", () => {
    assert.equal(customerOrderBodySchema.safeParse(checkoutBody()).success, true);
  });

  test("a store pickup address, null test code and a site-path image are accepted", () => {
    const body = checkoutBody({
      address: "Store Pickup: ANGKON Dhanmondi showroom",
      testEventCode: null,
      items: [{ productId: "101", quantity: "2", image: "/images/products/a.jpg", slug: "a" }],
    });
    assert.equal(customerOrderBodySchema.safeParse(body).success, true);
  });

  test("missing required fields keep the existing message", async () => {
    const { status, data } = await post(checkoutBody({ phone: "" }));
    assert.equal(status, 400);
    assert.equal(data.error, "Missing required order information (name, phone, address, items).");
  });

  test("a JSON array body is treated as missing information", async () => {
    const { status, data } = await post([1, 2, 3]);
    assert.equal(status, 400);
    assert.match(data.error, /Missing required order information/);
  });

  for (const [label, body, pattern] of [
    ["a non-text name", checkoutBody({ fullName: 12345 }), /Name must be text/],
    ["an address over 300 characters", checkoutBody({ address: "x".repeat(301) }), /Address must be at most 300/],
    ["order notes over 1,000 characters", checkoutBody({ orderNotes: "n".repeat(1001) }), /Order notes/],
    ["a phone with letters", checkoutBody({ phone: "call me maybe" }), /valid phone number/],
    ["items that are not a list", checkoutBody({ items: "abc" }), /Items must be a list/],
    ["more than 50 items", checkoutBody({ items: Array.from({ length: 51 }, (_, i) => ({ productId: i + 1, quantity: 1 })) }), /at most 50/],
    ["an object as quantity", checkoutBody({ items: [{ productId: 1, quantity: { $gt: 0 } }] }), /quantity must be a number/],
    ["a javascript: image URL", checkoutBody({ items: [{ productId: 1, quantity: 1, image: "javascript:alert(1)" }] }), /http\(s\) URL or a site path/],
    ["a protocol-relative image URL", checkoutBody({ items: [{ productId: 1, quantity: 1, image: "//evil.example/x.png" }] }), /http\(s\) URL or a site path/],
    ["policyAccepted as a string", checkoutBody({ policyAccepted: "false" }), /policyAccepted must be true or false/],
  ] as const) {
    test(`refuses ${label} with 400 VALIDATION_ERROR`, async () => {
      const { status, data } = await post(body);
      assert.equal(status, 400);
      assert.equal(data.code, "VALIDATION_ERROR");
      assert.match(data.error, pattern);
    });
  }
});
