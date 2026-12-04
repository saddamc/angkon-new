/**
 * Bodies of PUT /api/admin/products/[id] and POST /api/admin/products
 * (audit H-7). What ProductForm sends still saves; wrong types, oversized
 * lists, operator keys and identity fields never reach `$set`. Models are
 * stubbed; nothing contacts a database or Cloudinary.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { User } from "../../src/models/User.ts";
import { Product } from "../../src/models/Product.ts";
import { Settings } from "../../src/models/Settings.ts";
import { createAdminToken } from "../../src/server/auth/admin-auth.ts";
import {
  adminProductFieldsSchema,
  createAdminProductSchema,
} from "../../src/server/products/schemas/admin-product.schema.ts";
import * as productRoute from "../../src/app/api/admin/products/[id]/route.ts";
import * as productsRoute from "../../src/app/api/admin/products/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const cookie = `nb_admin_token=${createAdminToken({ sub: "boss@angkon.test", name: "Boss", role: "superadmin" })}`;

function put(body: unknown) {
  return new NextRequest("http://localhost/api/admin/products/228001", {
    method: "PUT",
    headers: { cookie, "content-type": "application/json", "user-agent": "node-test" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const ctx = { params: Promise.resolve({ id: "228001" }) };

/** What ProductForm sends for an edit (see ProductForm.tsx `wcBody`). */
const FORM_BODY = {
  name: "Silk Saree",
  slug: "silk-saree",
  short_description: "<p>Soft</p>",
  description: "<p>Hand woven</p>",
  regular_price: "4500",
  sale_price: "",
  buy_price: "",
  price: "4500",
  stock_status: "instock",
  manage_stock: true,
  stock_quantity: 7,
  images: [{ id: 11, src: "https://res.cloudinary.com/demo/image/upload/a.jpg", alt: "" }, { src: "/images/b.jpg", alt: "b" }],
  categories: [{ id: 5, name: "Sarees", slug: "sarees", parent: 0 }],
  sizes: ["S", "M"],
  colors: ["Red"],
  meta_data: [{ key: "_delivery_inside", value: "60" }, { id: 3, key: "_delivery_outside", value: "120" }],
  attributes: [{ id: 0, name: "Size", visible: true, variation: false, options: ["S", "M"] }],
};

let restore: () => void;
beforeEach(() => {
  restore = useFakeConnection();
});
afterEach(() => restore());

function stubPut(t: test.TestContext) {
  t.mock.method(User, "findOne", (() => query({ role: "superadmin", isActive: true })) as never);
  t.mock.method(Product, "findOne", (() => query({ _id: "p1", id: 228001, images: [] })) as never);
  t.mock.method(Settings, "findOneAndUpdate", (() => query({})) as never);
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  return t.mock.method(Product, "findOneAndUpdate", (() =>
    Promise.resolve({ id: 228001, slug: "silk-saree", name: "Silk Saree" })) as never);
}

const setOf = (update: ReturnType<typeof stubPut>) =>
  (update.mock.calls[0].arguments[1] as { $set: Record<string, unknown> }).$set;

describe("admin product bodies", () => {
  test("the body ProductForm sends is accepted for update and create", () => {
    assert.equal(adminProductFieldsSchema.safeParse(FORM_BODY).success, true);
    assert.equal(createAdminProductSchema.safeParse(FORM_BODY).success, true);
  });

  test("a plain field update is saved", async (t) => {
    const update = stubPut(t);
    const res = await productRoute.PUT(put({ name: "New name", regular_price: 500 }), ctx);
    assert.equal(res.status, 200);
    assert.equal(setOf(update).name, "New name");
    assert.equal(setOf(update).regular_price, "500");
  });

  test("identity and bookkeeping keys are never written", async (t) => {
    const update = stubPut(t);
    const res = await productRoute.PUT(
      put({ name: "x", _id: "65a1b2c3d4e5f60718293a4b", id: 1, __v: 9, createdAt: "2020-01-01" }),
      ctx
    );
    assert.equal(res.status, 200);
    const set = setOf(update);
    for (const key of ["_id", "id", "__v", "createdAt"]) assert.equal(key in set, false, key);
  });

  for (const [label, body, pattern] of [
    ["an operator key", { name: "x", $where: "1" }, /not allowed/],
    ["a dotted key", { "images.0.src": "javascript:x" }, /not allowed/],
    ["a non-text name", { name: { $gt: "" } }, /Product name must be text/],
    ["a list as the price", { regular_price: [1] }, /Regular price must be a number/],
    ["manage_stock as a string", { manage_stock: "yes" }, /manage_stock must be true or false/],
    ["51 images", { images: Array.from({ length: 51 }, (_, i) => `/i/${i}.jpg`) }, /at most 50 images/],
    ["images that are not a list", { images: "a.jpg" }, /Images must be a list/],
  ] as const) {
    test(`${label} is refused with 400 before any write`, async (t) => {
      const update = stubPut(t);
      const res = await productRoute.PUT(put(body), ctx);
      const data = await res.json();
      assert.equal(res.status, 400);
      assert.equal(data.code, "VALIDATION_ERROR");
      assert.match(data.error, pattern);
      assert.equal(update.mock.callCount(), 0);
    });
  }

  test("invalid JSON is a 400, not a 500", async (t) => {
    const update = stubPut(t);
    const res = await productRoute.PUT(put("{not json"), ctx);
    assert.equal(res.status, 400);
    assert.equal(update.mock.callCount(), 0);
  });

  test("create refuses a non-text name and a list of 101 sizes", async (t) => {
    t.mock.method(User, "findOne", (() => query({ role: "superadmin", isActive: true })) as never);
    t.mock.method(console, "error", () => {});
    const create = t.mock.method(Product, "create", (() => Promise.resolve({})) as never);
    for (const body of [{ name: 5 }, { name: "ok", sizes: Array.from({ length: 101 }, (_, i) => `S${i}`) }]) {
      const res = await productsRoute.POST(
        new NextRequest("http://localhost/api/admin/products", {
          method: "POST",
          headers: { cookie, "content-type": "application/json", "user-agent": "node-test" },
          body: JSON.stringify(body),
        })
      );
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, "VALIDATION_ERROR");
    }
    assert.equal(create.mock.callCount(), 0);
  });
});
