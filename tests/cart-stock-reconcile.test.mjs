import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const { reconcileCartWithStock } = await import("../src/lib/storefront/cart-stock.ts");

const line = (productId, quantity, extra = {}) => ({
  productId,
  name: `Product ${productId}`,
  slug: `p-${productId}`,
  price: 1000,
  quantity,
  maxQuantity: 10,
  shippingClassId: 0,
  ...extra,
});

test("enough stock: cart is unchanged and returned as is", () => {
  const items = [line(1, 2)];
  const r = reconcileCartWithStock(items, [{ productId: 1, inStock: true, available: 10 }]);
  assert.equal(r.changed, false);
  assert.equal(r.items, items);
  assert.deepEqual(r.notices, []);
});

test("someone bought it: quantity is lowered to what is left, with a message", () => {
  const r = reconcileCartWithStock([line(1, 5)], [{ productId: 1, name: "Emerald", inStock: true, available: 2 }]);
  assert.equal(r.changed, true);
  assert.equal(r.items[0].quantity, 2);
  assert.equal(r.items[0].maxQuantity, 2);
  assert.match(r.notices[0], /Only 2 of "Emerald" are left/);
});

test("last unit: singular wording", () => {
  const r = reconcileCartWithStock([line(1, 3)], [{ productId: 1, name: "Emerald", inStock: true, available: 1 }]);
  assert.match(r.notices[0], /Only 1 of "Emerald" is left/);
});

test("sold out: the item is removed with a message", () => {
  const r = reconcileCartWithStock([line(1, 1), line(2, 1)], [
    { productId: 1, name: "Emerald", inStock: false, available: 0 },
    { productId: 2, inStock: true, available: 5 },
  ]);
  assert.deepEqual(r.items.map((i) => i.productId), [2]);
  assert.match(r.notices[0], /"Emerald" just sold out/);
});

test("zero available counts as sold out even if marked in stock", () => {
  const r = reconcileCartWithStock([line(1, 1)], [{ productId: 1, inStock: true, available: 0 }]);
  assert.equal(r.items.length, 0);
});

test("deleted product (missing from the snapshot) is removed", () => {
  const r = reconcileCartWithStock([line(9, 1)], []);
  assert.equal(r.items.length, 0);
  assert.match(r.notices[0], /no longer available/);
});

test("sizes of one product share the stock, first lines keep theirs", () => {
  const items = [line(1, 2, { size: "M" }), line(1, 2, { size: "L" }), line(1, 2, { size: "XL" })];
  const r = reconcileCartWithStock(items, [{ productId: 1, name: "Shirt", inStock: true, available: 3 }]);
  assert.deepEqual(r.items.map((i) => [i.size, i.quantity]), [["M", 2], ["L", 1]]);
  assert.equal(r.notices.length, 1, "one message per product");
});

test("untracked stock: no limit message, quantity kept", () => {
  const r = reconcileCartWithStock([line(1, 4, { maxQuantity: 99 })], [{ productId: 1, inStock: true, available: null }]);
  assert.equal(r.changed, false);
  assert.equal(r.items[0].quantity, 4);
});

test("stock increased: the saved limit is refreshed quietly", () => {
  const r = reconcileCartWithStock([line(1, 1, { maxQuantity: 2 })], [{ productId: 1, inStock: true, available: 8 }]);
  assert.equal(r.items[0].maxQuantity, 8);
  assert.deepEqual(r.notices, []);
});

test("cart screens and checkout use the live stock check (source checks)", () => {
  const read = (p) => fs.readFileSync(p, "utf8");
  assert.ok(read("src/app/cart/page.tsx").includes("useCartStockSync()"));
  assert.ok(read("src/components/layout/cart-drawer.tsx").includes("useCartStockSync(open)"));
  const flow = read("src/app/checkout/_hooks/use-checkout-flow.ts");
  assert.ok(flow.includes("useCartStockSync()"));
  assert.ok(flow.includes("await refreshCartStock()"), "re-checks before ordering");
  assert.ok(flow.includes('result?.code === "INSUFFICIENT_STOCK"'), "handles the server stock refusal");
  const route = read("src/app/api/cart/stock/route.ts");
  assert.ok(route.includes("Product.find"), "reads live stock from the database, not the cache");
  assert.ok(!route.includes("getAllDbProducts"));
});
