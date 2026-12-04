/**
 * Releasing an order's stock restores every product exactly once, even when
 * a first attempt fails partway (audit M-4).
 *
 * Before: if restoring the second product failed, `stockReleasedAt` was reset
 * and the retry incremented the first product again (phantom stock that can
 * then be oversold). Now each product is claimed on the order before it is
 * restored, and a retry skips the products already restored.
 *
 * Order and Product model methods are replaced by an in-memory fake; nothing
 * contacts a database.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { Order } from "../../src/models/Order.ts";
import { Product } from "../../src/models/Product.ts";
import { releaseStockForOrder } from "../../src/server/products/stock.ts";
import { query } from "./helpers/fake-db.ts";

const ORDER_ID = "65a1b2c3d4e5f60718293a4c";

function fakeWorld(t: test.TestContext, opts: { failOnceFor?: number } = {}) {
  const order: Record<string, any> = {
    _id: ORDER_ID,
    stockReservedAt: new Date(),
    stockReleasedAt: null,
    stockReleasedProductIds: [],
    shipmentStatus: "not_booked",
    items: [
      { productId: 1, quantity: 2, name: "A" },
      { productId: 2, quantity: 1, name: "B" },
      { productId: 3, quantity: 5, name: "C (not managed)" },
    ],
  };
  const stock: Record<number, number> = { 1: 10, 2: 10 };
  let failures = opts.failOnceFor ? 1 : 0;

  const matches = (filter: Record<string, any>) => {
    const ids = filter.stockReleasedProductIds;
    if (ids && typeof ids === "object" && "$ne" in ids && order.stockReleasedProductIds.includes(ids.$ne)) return false;
    if (filter.$or && order.stockReleasedAt) return false; // release claim: needs stockReleasedAt null
    return true;
  };

  const apply = (update: Record<string, any>) => {
    for (const [k, v] of Object.entries(update.$set ?? {})) order[k] = v;
    for (const [k, v] of Object.entries(update.$addToSet ?? {})) if (!order[k].includes(v)) order[k].push(v);
    for (const [k, v] of Object.entries(update.$pull ?? {})) order[k] = order[k].filter((x: unknown) => x !== v);
  };

  t.mock.method(Order, "findOneAndUpdate", ((filter: any, update: any) => {
    if (!matches(filter)) return Promise.resolve(null);
    apply(update);
    return Promise.resolve({ ...order, items: order.items });
  }) as never);
  t.mock.method(Order, "updateOne", ((filter: any, update: any) => {
    if (!matches(filter)) return Promise.resolve({ matchedCount: 0, modifiedCount: 0 });
    apply(update);
    return Promise.resolve({ matchedCount: 1, modifiedCount: 1 });
  }) as never);
  t.mock.method(Product, "find", (() =>
    query([{ id: 1, stock_quantity: stock[1] }, { id: 2, stock_quantity: stock[2] }])) as never);
  t.mock.method(Product, "findOneAndUpdate", ((filter: any, update: any) => {
    if (filter.id === opts.failOnceFor && failures > 0) {
      failures -= 1;
      return Promise.reject(new Error("connection reset"));
    }
    if (!(filter.id in stock)) return Promise.resolve(null);
    stock[filter.id] += update.$inc.stock_quantity;
    return Promise.resolve({ id: filter.id, stock_quantity: stock[filter.id] });
  }) as never);
  t.mock.method(Product, "updateOne", (() => Promise.resolve({})) as never);

  return { order, stock };
}

describe("releaseStockForOrder", () => {
  test("restores each managed product once and marks the order released", async (t) => {
    const { order, stock } = fakeWorld(t);
    const result = await releaseStockForOrder(order as any);
    assert.equal(result.released, true);
    assert.deepEqual(stock, { 1: 12, 2: 11 });
    assert.ok(order.stockReleasedAt);
  });

  test("a second call does nothing", async (t) => {
    const { order, stock } = fakeWorld(t);
    await releaseStockForOrder(order as any);
    const again = await releaseStockForOrder(order as any);
    assert.equal(again.released, false);
    assert.deepEqual(stock, { 1: 12, 2: 11 });
  });

  test("after a partial failure the retry does not restore the first product again", async (t) => {
    const { order, stock } = fakeWorld(t, { failOnceFor: 2 });
    await assert.rejects(() => releaseStockForOrder(order as any), /connection reset/);
    assert.equal(order.stockReleasedAt, null, "a retry must stay possible");
    assert.deepEqual(stock, { 1: 12, 2: 10 });

    const retry = await releaseStockForOrder(order as any);
    assert.equal(retry.released, true);
    assert.deepEqual(stock, { 1: 12, 2: 11 }, "product 1 restored once, product 2 once");
  });

  test("a fully released order clears its per-product progress, so a reopened order can release again", async (t) => {
    const { order, stock } = fakeWorld(t);
    await releaseStockForOrder(order as any);
    assert.deepEqual(order.stockReleasedProductIds, []);
    // Reopen: stock is reserved again (simulated) and released again later.
    order.stockReleasedAt = null;
    stock[1] -= 2;
    stock[2] -= 1;
    await releaseStockForOrder(order as any);
    assert.deepEqual(stock, { 1: 12, 2: 11 });
  });
});
