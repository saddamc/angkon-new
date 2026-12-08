/**
 * Behaviour of the admin category routes: [id] (PATCH/PUT), move-products,
 * relocate, reorder, plus the session check on the list route.
 *
 * Written against the routes before their logic moved into a service, and
 * run unchanged after, so the move is shown not to change any response.
 * No database, Cloudinary or src/data file is touched: models are stubbed,
 * NODE_ENV=test makes the Cloudinary helpers no-ops, and
 * real-categories.json is faked in memory.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import { NextRequest } from "next/server";
import { Category } from "../../src/models/Category.ts";
import { Product } from "../../src/models/Product.ts";
import { Settings } from "../../src/models/Settings.ts";
import { User } from "../../src/models/User.ts";
import { createAdminToken, requireAdminSessionCore } from "../../src/server/auth/admin-auth.ts";
import * as listRoute from "../../src/app/api/admin/categories/route.ts";
import * as idRoute from "../../src/app/api/admin/categories/[id]/route.ts";
import * as moveRoute from "../../src/app/api/admin/categories/move-products/route.ts";
import * as relocateRoute from "../../src/app/api/admin/categories/relocate/route.ts";
import * as reorderRoute from "../../src/app/api/admin/categories/reorder/route.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";
import { fakeCategoriesFile } from "./helpers/fake-catalog-file.ts";

const BASE = "http://localhost:3000/api/admin/categories";
const cookie = () => `nb_admin_token=${createAdminToken({ sub: "admin@angkon.test", name: "Admin", role: "admin" })}`;

function req(path: string, method: string, body?: unknown, raw?: string) {
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: { cookie: cookie(), "content-type": "application/json" },
    ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function json(res: Response) {
  return { status: res.status, data: await res.json() };
}

/** A small tree: Men (10) > Shirts (11) > Formal (12); Women (20). */
function tree() {
  return [
    { id: 10, name: "Men", slug: "men", parent: 0, linked_parents: [] },
    { id: 11, name: "Shirts", slug: "shirts", parent: 10, linked_parents: [] },
    { id: 12, name: "Formal", slug: "formal", parent: 11, linked_parents: [] },
    { id: 20, name: "Women", slug: "women", parent: 0, linked_parents: [] },
  ];
}

describe("admin category routes", () => {
  let restoreConnection: () => void;
  let savedNodeEnv: string | undefined;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
    savedNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
  });
  afterEach(() => {
    restoreConnection();
    (process.env as Record<string, string | undefined>).NODE_ENV = savedNodeEnv;
    syncBuiltinESMExports();
  });

  /** Signed-in admin, catalog version bump and product-ref sync stubbed, warnings silenced. */
  function base(t: test.TestContext, categories = tree()) {
    t.mock.method(User, "findOne", (() => query({ role: "admin", isActive: true })) as never);
    t.mock.method(Settings, "findOneAndUpdate", (() => Promise.resolve({})) as never);
    const categoryFind = t.mock.method(Category, "find", (() => query(categories)) as never);
    const productRefSync = t.mock.method(Product, "updateMany", (() => Promise.resolve({ modifiedCount: 0 })) as never);
    t.mock.method(console, "warn", () => {});
    t.mock.method(console, "error", () => {});
    return { categoryFind, productRefSync };
  }

  test("every route answers 401 without a session, like requireAdminSessionCore", async (t) => {
    t.mock.method(User, "findOne", (() => query({ role: "admin", isActive: true })) as never);
    const handlers: Array<[string, string, (r: NextRequest, c?: any) => Promise<Response>]> = [
      ["", "GET", listRoute.GET],
      ["", "POST", listRoute.POST],
      ["?id=10", "DELETE", listRoute.DELETE],
      ["/10", "PATCH", idRoute.PATCH],
      ["/10", "PUT", idRoute.PUT],
      ["/move-products", "POST", moveRoute.POST],
      ["/relocate", "POST", relocateRoute.POST],
      ["/reorder", "POST", reorderRoute.POST],
    ];
    for (const [path, method, handler] of handlers) {
      const anonymous = () => new NextRequest(`${BASE}${path}`, { method });
      const expected = (await requireAdminSessionCore(anonymous())).response!;
      const res = await handler(anonymous(), ctx("10"));
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.deepEqual(await res.json(), await expected.json(), `${method} ${path}`);
    }
  });

  describe("PATCH /api/admin/categories/[id]", () => {
    function stubCategory(t: test.TestContext, existing: Record<string, unknown> | null, opts: { slugTaken?: boolean } = {}) {
      const findOne = t.mock.method(Category, "findOne", (() => Promise.resolve(existing)) as never);
      const exists = t.mock.method(Category, "exists", (() => Promise.resolve(opts.slugTaken ? { _id: "x" } : null)) as never);
      const update = t.mock.method(Category, "findOneAndUpdate", ((_q: unknown, change: any) =>
        Promise.resolve(existing ? { ...existing, ...change.$set } : null)) as never);
      return { findOne, exists, update };
    }

    test("looks a numeric id up by id and anything else by slug", async (t) => {
      base(t);
      fakeCategoriesFile(t, null);
      const { findOne } = stubCategory(t, null);
      await idRoute.PATCH(req("/11", "PATCH", { name: "x" }), ctx("11"));
      await idRoute.PATCH(req("/shirts", "PATCH", { name: "x" }), ctx("shirts"));
      assert.deepEqual(findOne.mock.calls[0].arguments[0], { id: 11 });
      assert.deepEqual(findOne.mock.calls[1].arguments[0], { slug: "shirts" });
    });

    test("returns 404 for an unknown category", async (t) => {
      base(t);
      stubCategory(t, null);
      assert.deepEqual(await json(await idRoute.PATCH(req("/99", "PATCH", { name: "x" }), ctx("99"))), {
        status: 404,
        data: { error: "Category not found" },
      });
    });

    test("refuses an empty name", async (t) => {
      base(t);
      const { update } = stubCategory(t, { ...tree()[1] });
      assert.deepEqual(await json(await idRoute.PATCH(req("/11", "PATCH", { name: "   " }), ctx("11"))), {
        status: 400,
        data: { error: "Category name cannot be empty." },
      });
      assert.equal(update.mock.callCount(), 0);
    });

    test("refuses a slug another category already uses", async (t) => {
      base(t);
      const { exists } = stubCategory(t, { ...tree()[1] }, { slugTaken: true });
      const res = await json(await idRoute.PATCH(req("/11", "PATCH", { slug: "Women Tops" }), ctx("11")));
      assert.deepEqual(res, { status: 409, data: { error: 'The slug "women-tops" is already used by another category.' } });
      assert.deepEqual(exists.mock.calls[0].arguments[0], { slug: "women-tops", id: { $ne: 11 } });
    });

    test("refuses to move a category inside its own sub-category", async (t) => {
      base(t);
      const { update } = stubCategory(t, { ...tree()[0] });
      const res = await json(await idRoute.PATCH(req("/10", "PATCH", { parent: 12 }), ctx("10")));
      assert.deepEqual(res, { status: 400, data: { error: "A category cannot be placed inside itself or its own sub-category." } });
      assert.equal(update.mock.callCount(), 0);
    });

    test("saves only whitelisted fields, drops itself from linked parents and syncs products and the JSON file", async (t) => {
      const { productRefSync } = base(t);
      const file = fakeCategoriesFile(t, tree());
      const { update } = stubCategory(t, { ...tree()[1], image: null });

      const res = await json(
        await idRoute.PATCH(
          req("/11", "PATCH", { name: " Casual Shirts ", parent: 20, linked_parents: [11, 10, "x"], hacker: true, menu_order: "3" }),
          ctx("11")
        )
      );

      assert.equal(res.status, 200);
      assert.equal(res.data.name, "Casual Shirts");
      assert.equal(res.data.parent, 20);
      const [filter, change] = update.mock.calls[0].arguments as [unknown, any];
      assert.deepEqual(filter, { id: 11 });
      assert.deepEqual(change.$set, { name: "Casual Shirts", parent: 20, linked_parents: [10], menu_order: 3 });

      assert.ok(productRefSync.mock.callCount() > 0, "product category copies are refreshed");
      assert.equal(file.writes.length, 1);
      const saved = file.writes[0].find((c) => c.id === 11)!;
      assert.equal(saved.parent, 20);
      assert.deepEqual(saved.linked_parents, [10]);
      assert.equal(saved.hacker, true, "the JSON copy merges the raw body, as before");
    });

    test("PUT behaves like PATCH", async (t) => {
      base(t);
      fakeCategoriesFile(t, null);
      stubCategory(t, { ...tree()[1] });
      assert.equal(idRoute.PUT, idRoute.PATCH);
      const res = await idRoute.PUT(req("/11", "PUT", { description: "Cotton" }), ctx("11"));
      assert.equal(res.status, 200);
    });

    test("invalid JSON answers 500 with the old message", async (t) => {
      base(t);
      stubCategory(t, { ...tree()[1] });
      assert.deepEqual(await json(await idRoute.PATCH(req("/11", "PATCH", undefined, "{oops"), ctx("11"))), {
        status: 500,
        data: { error: "Failed to update category" },
      });
    });
  });

  describe("POST /api/admin/categories/move-products", () => {
    function product(id: number, categories: Array<Record<string, unknown>>) {
      const doc: Record<string, any> = { id, slug: `p-${id}`, categories, images: [] };
      doc.save = async () => doc;
      return doc;
    }

    test("needs both from and to", async (t) => {
      base(t);
      for (const body of [{}, { from: 11 }, { to: 20 }]) {
        assert.deepEqual(await json(await moveRoute.POST(req("/move-products", "POST", body))), {
          status: 400,
          data: { error: "from and to category IDs are required" },
        });
      }
    });

    test("moving to the same category does nothing", async (t) => {
      base(t);
      const find = t.mock.method(Product, "find", (() => Promise.resolve([])) as never);
      assert.deepEqual(await json(await moveRoute.POST(req("/move-products", "POST", { from: 11, to: 11 }))), {
        status: 200,
        data: { ok: true, moved: 0 },
      });
      assert.equal(find.mock.callCount(), 0);
    });

    test("returns 404 when the target category does not exist", async (t) => {
      base(t);
      t.mock.method(Category, "findOne", (() => query(null)) as never);
      assert.deepEqual(await json(await moveRoute.POST(req("/move-products", "POST", { from: 11, to: 99 }))), {
        status: 404,
        data: { error: "Target category not found" },
      });
    });

    test("replaces the source category with the target on every product, without duplicates", async (t) => {
      base(t);
      t.mock.method(Category, "findOne", (() => query(tree()[3])) as never);
      const a = product(1, [{ id: 11, name: "Shirts", slug: "shirts", parent: 10 }, { id: 30, name: "Sale", slug: "sale", parent: 0 }]);
      const b = product(2, [{ id: 11, name: "Shirts", slug: "shirts", parent: 10 }, { id: 20, name: "Women", slug: "women", parent: 0 }]);
      const find = t.mock.method(Product, "find", (() => Promise.resolve([a, b])) as never);

      const res = await json(await moveRoute.POST(req("/move-products", "POST", { from: "11", to: "20" })));

      assert.deepEqual(res, { status: 200, data: { ok: true, moved: 2, total: 2 } });
      assert.deepEqual(find.mock.calls[0].arguments[0], { "categories.id": 11 });
      assert.deepEqual(a.categories.map((c: any) => c.id), [30, 20]);
      assert.deepEqual(a.categories[1], { id: 20, name: "Women", slug: "women", parent: 0 });
      assert.deepEqual(b.categories.map((c: any) => c.id), [20]);
    });

    test("invalid JSON answers 500 with the old message", async (t) => {
      base(t);
      assert.deepEqual(await json(await moveRoute.POST(req("/move-products", "POST", undefined, "nope"))), {
        status: 500,
        data: { error: "Failed to move products" },
      });
    });
  });

  describe("POST /api/admin/categories/relocate", () => {
    function stubRelocate(t: test.TestContext, existing: Record<string, unknown> | null = tree()[2]) {
      t.mock.method(Category, "findOne", (() => query(existing)) as never);
      return t.mock.method(Category, "findOneAndUpdate", ((_q: unknown, change: any) =>
        Promise.resolve(existing ? { ...existing, ...change.$set } : null)) as never);
    }

    test("needs id and parent", async (t) => {
      base(t);
      for (const body of [{}, { id: 12 }, { parent: 0 }]) {
        assert.deepEqual(await json(await relocateRoute.POST(req("/relocate", "POST", body))), {
          status: 400,
          data: { error: "id and parent are required" },
        });
      }
    });

    test("refuses a category as its own parent, or under its own descendant", async (t) => {
      base(t);
      const update = stubRelocate(t, tree()[0]);
      assert.deepEqual(await json(await relocateRoute.POST(req("/relocate", "POST", { id: 10, parent: 10 }))), {
        status: 400,
        data: { error: "Cannot make category a child of itself" },
      });
      assert.deepEqual(await json(await relocateRoute.POST(req("/relocate", "POST", { id: 10, parent: 12 }))), {
        status: 400,
        data: { error: "A category cannot be placed inside itself or its own sub-category." },
      });
      assert.equal(update.mock.callCount(), 0);
    });

    test("returns 404 for an unknown category", async (t) => {
      base(t);
      stubRelocate(t, null);
      assert.deepEqual(await json(await relocateRoute.POST(req("/relocate", "POST", { id: 99, parent: 0 }))), {
        status: 404,
        data: { error: "Category not found" },
      });
    });

    test("moves the category, sets its position, cleans linked parents and syncs the JSON file", async (t) => {
      base(t);
      const file = fakeCategoriesFile(t, [{ ...tree()[2], linked_parents: [20, 0, 12, 10] }]);
      const update = stubRelocate(t);

      const res = await json(await relocateRoute.POST(req("/relocate", "POST", { id: "12", parent: "20", index: 4 })));

      assert.equal(res.status, 200);
      assert.equal(res.data.ok, true);
      assert.equal(res.data.category.parent, 20);
      assert.deepEqual(res.data.cloudinarySync, { moved: 0, skipped: 0, failed: 0, cleanedFolders: [], errors: [] });
      const [filter, change] = update.mock.calls[0].arguments as [unknown, any];
      assert.deepEqual(filter, { id: 12 });
      assert.deepEqual(change, {
        $set: { parent: 20, menu_order: 4 },
        $pull: { linked_parents: { $in: [20, 0, 12] } },
      });
      assert.equal(file.writes.length, 1);
      assert.deepEqual(file.writes[0][0], { ...tree()[2], parent: 20, menu_order: 4, linked_parents: [10] });
    });

    test("moving to the top level (parent 0) skips the loop check", async (t) => {
      const { categoryFind } = base(t);
      fakeCategoriesFile(t, null);
      stubRelocate(t);
      const res = await relocateRoute.POST(req("/relocate", "POST", { id: 12, parent: 0 }));
      assert.equal(res.status, 200);
      const loopCheck = categoryFind.mock.calls.filter((c) => JSON.stringify(c.arguments[0]) === "{}");
      assert.equal(loopCheck.length, 0, "no full category scan for a top-level move");
    });
  });

  describe("POST /api/admin/categories/reorder", () => {
    test("needs at least one item", async (t) => {
      base(t);
      for (const body of [{}, { items: [] }, []]) {
        assert.deepEqual(await json(await reorderRoute.POST(req("/reorder", "POST", body))), {
          status: 400,
          data: { error: "No items provided for reordering" },
        });
      }
    });

    test("refuses a reorder that would create a loop", async (t) => {
      base(t);
      const bulk = t.mock.method(Category, "bulkWrite", (() => Promise.resolve({})) as never);
      const res = await json(await reorderRoute.POST(req("/reorder", "POST", { items: [{ id: 10, menu_order: 0, parent: 12 }] })));
      assert.deepEqual(res, { status: 400, data: { error: "A category cannot be placed inside itself or its own sub-category." } });
      assert.equal(bulk.mock.callCount(), 0);
    });

    test("writes every position in one bulk write and syncs the JSON file", async (t) => {
      base(t);
      const file = fakeCategoriesFile(t, [{ ...tree()[1], linked_parents: [20, 7] }, tree()[3]]);
      const bulk = t.mock.method(Category, "bulkWrite", (() => Promise.resolve({})) as never);

      const res = await json(
        await reorderRoute.POST(req("/reorder", "POST", { items: [{ id: 11, menu_order: 2, parent: 20 }, { id: "20", menu_order: "1" }] }))
      );

      assert.equal(res.status, 200);
      assert.deepEqual(res.data.success, true);
      assert.equal(res.data.message, "Successfully reordered 2 categories");
      assert.equal(res.data.count, 2);
      assert.deepEqual(res.data.cloudinarySync, { moved: 0, skipped: 0, failed: 0, cleanedFolders: [], errors: [] });
      assert.deepEqual(bulk.mock.calls[0].arguments[0], [
        {
          updateOne: {
            filter: { id: 11 },
            update: { $set: { menu_order: 2, parent: 20 }, $pull: { linked_parents: { $in: [20, 0, 11] } } },
          },
        },
        { updateOne: { filter: { id: 20 }, update: { $set: { menu_order: 1 } } } },
      ]);
      assert.equal(file.writes.length, 1);
      assert.deepEqual(file.writes[0][0], { ...tree()[1], menu_order: 2, parent: 20, linked_parents: [7] });
      assert.equal(file.writes[0][1].menu_order, "1", "the JSON copy keeps the value as sent");
    });

    test("a plain array body works, and unchanged parents skip the folder sync", async (t) => {
      base(t);
      fakeCategoriesFile(t, null);
      t.mock.method(Category, "bulkWrite", (() => Promise.resolve({})) as never);
      const res = await json(await reorderRoute.POST(req("/reorder", "POST", [{ id: 11, menu_order: 0, parent: 10 }])));
      assert.equal(res.status, 200);
      assert.equal("cloudinarySync" in res.data, false);
    });

    test("invalid JSON answers 500 with the old message", async (t) => {
      base(t);
      assert.deepEqual(await json(await reorderRoute.POST(req("/reorder", "POST", undefined, "["))), {
        status: 500,
        data: { error: "Failed to reorder categories" },
      });
    });
  });
});

describe("GET / POST / DELETE /api/admin/categories", () => {
  let restoreConnection: () => void;
  beforeEach(() => {
    restoreConnection = useFakeConnection();
  });
  afterEach(() => restoreConnection());

  function signedIn(t: test.TestContext) {
    t.mock.method(User, "findOne", (() => query({ role: "admin", isActive: true })) as never);
    t.mock.method(console, "error", () => {});
    t.mock.method(console, "warn", () => {});
  }

  test("POST needs a category name", async (t) => {
    signedIn(t);
    for (const body of [{}, { name: "   " }, null]) {
      assert.deepEqual(await json(await listRoute.POST(req("", "POST", body))), {
        status: 400,
        data: { error: "Category name is required." },
      });
    }
  });

  test("POST errors answer 500 with the error's own message", async (t) => {
    signedIn(t);
    t.mock.method(Category, "exists", (() => Promise.reject(new Error("slug lookup failed"))) as never);
    assert.deepEqual(await json(await listRoute.POST(req("", "POST", { name: "Shoes" }))), {
      status: 500,
      data: { error: "slug lookup failed" },
    });
  });

  test("DELETE needs an id and returns 404 for an unknown category", async (t) => {
    signedIn(t);
    assert.deepEqual(await json(await listRoute.DELETE(req("", "DELETE"))), {
      status: 400,
      data: { error: "Missing category id" },
    });
    t.mock.method(Category, "findOne", (() => query(null)) as never);
    assert.deepEqual(await json(await listRoute.DELETE(req("?id=99", "DELETE"))), {
      status: 404,
      data: { error: "Category not found", analysis: null },
    });
  });

  test("DELETE never deletes products: sub-categories need cascade, reassign needs a destination", async (t) => {
    signedIn(t);
    t.mock.method(Category, "findOne", (() => query(tree()[1])) as never);
    t.mock.method(Category, "find", (() => query(tree())) as never);
    t.mock.method(Product, "find", (() => query([])) as never);
    const deleteProducts = t.mock.method(Product, "deleteMany", (() => query({ deletedCount: 0 })) as never);
    const deleteCategories = t.mock.method(Category, "deleteMany", (() => query({ deletedCount: 0 })) as never);

    const noCascade = await json(await listRoute.DELETE(req("?id=11&mode=delete_products", "DELETE")));
    assert.equal(noCascade.status, 409);
    assert.match(String((noCascade.data as { error: string }).error), /has 1 sub-category/);

    const noDestination = await json(await listRoute.DELETE(req("?id=11&mode=reassign&cascade=true", "DELETE")));
    assert.equal(noDestination.status, 400);
    assert.equal((noDestination.data as { error: string }).error, "Choose a destination category.");

    assert.equal(deleteProducts.mock.callCount(), 0);
    assert.equal(deleteCategories.mock.callCount(), 0);
  });
});
