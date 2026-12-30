/**
 * Product page titles and share-image descriptions must not call a bag or
 * other accessory a "3-Piece Suit". The outfit type shows only when the product has one.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { getProductSeo } from "../src/lib/seo/product-seo.ts";
import type { WooProduct } from "../src/types/product.ts";

const product = (attributes: Array<{ name: string; options: string[] }> = []) =>
  ({ slug: "quilted-elegance-shoulder-bag", name: "Quilted Elegance Shoulder Bag", attributes }) as unknown as WooProduct;

test("a product without an outfit type uses only its own name", () => {
  const seo = getProductSeo(product([{ name: "Size", options: ["M"] }]));
  assert.equal(seo.seoTitle, "Quilted Elegance Shoulder Bag | ANGKON");
  assert.equal(seo.imageAlt, "Quilted Elegance Shoulder Bag");
  assert.doesNotMatch(JSON.stringify(seo), /3-piece|three piece|suit/i);
});

test("an outfit type set on the product still shows", () => {
  const seo = getProductSeo(product([{ name: "Outfit", options: ["Co-ord Set"] }]));
  assert.equal(seo.seoTitle, "Quilted Elegance Shoulder Bag — Co-ord Set | ANGKON");
});

test("an empty outfit type counts as none", () => {
  const seo = getProductSeo(product([{ name: "Outfit", options: [" "] }]));
  assert.equal(seo.seoTitle, "Quilted Elegance Shoulder Bag | ANGKON");
});
