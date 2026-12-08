/**
 * Safe category deletion: deleting a category never deletes products or
 * product images. Products keep their other categories; products left with
 * none go to the protected "Uncategorized" category (or a chosen destination).
 * Also covers the shared "is this image still used?" check.
 */
import test, { describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";
import { Category } from "../../src/models/Category.ts";
import { Product } from "../../src/models/Product.ts";
import { Settings } from "../../src/models/Settings.ts";
import { AdminAuditLog } from "../../src/models/AdminAuditLog.ts";
import { deleteCategorySafely, foldersOwnedByDeletedCategories } from "../../src/server/categories/category-deletion.ts";
import { isImageStillReferenced, isFolderStillReferenced } from "../../src/server/catalog/image-references.ts";
import {
  collectDescendantIds,
  isProtectedCategory,
  isUncategorizedCategory,
  legitimateCategories,
  normalizeCategorySelection,
  wouldCreateCycle,
} from "../../src/lib/categories/system.ts";
import { query, useFakeConnection } from "./helpers/fake-db.ts";

const UNCATEGORIZED = { id: 1999, name: "Uncategorized", slug: "uncategorized", parent: 0, isSystem: true, systemKey: "UNCATEGORIZED" };
const WOMEN = { id: 10, name: "Women", slug: "women", parent: 0, image: null };
const SAREE = { id: 11, name: "Saree", slug: "saree", parent: 10, image: null };
const MEN = { id: 20, name: "Men", slug: "men", parent: 0, image: null, is_active: true };
const ALL = [WOMEN, SAREE, MEN, UNCATEGORIZED];

const ref = (c: { id: number; name: string; slug: string; parent: number }) => ({
  id: c.id,
  name: c.name,
  slug: c.slug,
  parent: c.parent,
});

describe("system category rules", () => {
  test("Uncategorized is recognised by system key or slug and is protected", () => {
    assert.equal(isUncategorizedCategory(UNCATEGORIZED), true);
    assert.equal(isUncategorizedCategory({ slug: "Uncategorized" }), true);
    assert.equal(isUncategorizedCategory(WOMEN), false);
    assert.equal(isProtectedCategory(UNCATEGORIZED), true);
    assert.equal(isProtectedCategory(WOMEN), false);
  });

  test("a real category always replaces Uncategorized in a selection", () => {
    assert.deepEqual(normalizeCategorySelection([UNCATEGORIZED, WOMEN, WOMEN]).map((c) => c.id), [10]);
    assert.deepEqual(normalizeCategorySelection([UNCATEGORIZED]).map((c) => c.id), [1999]);
    assert.deepEqual(legitimateCategories([UNCATEGORIZED, MEN]).map((c) => c.id), [20]);
  });

  test("descendants and cycles are found across the tree", () => {
    assert.deepEqual(collectDescendantIds(ALL, 10), [11]);
    assert.equal(wouldCreateCycle(ALL, 10, 11), true);
    assert.equal(wouldCreateCycle(ALL, 10, 20), false);
  });
});

describe("Cloudinary folders of a deleted category", () => {
  test("a deleted category owns its product folder and its banner folder", () => {
    const all = [...ALL, { id: 30, name: "another one", slug: "another-one", parent: 0 }];
    assert.deepEqual(foldersOwnedByDeletedCategories(all, [30]).sort(), ["ANGKON/ANOTHER_ONE", "ANGKON/CATEGORIES/ANOTHER_ONE"]);
  });

  test("sub-category folders come first, so parents are removed after their children", () => {
    const folders = foldersOwnedByDeletedCategories(ALL, [10, 11]);
    assert.deepEqual([...folders].sort(), [
      "ANGKON/CATEGORIES/WOMEN",
      "ANGKON/CATEGORIES/WOMEN/SAREE",
      "ANGKON/WOMEN",
      "ANGKON/WOMEN/SAREE",
    ]);
    assert.ok(folders.indexOf("ANGKON/WOMEN") > folders.indexOf("ANGKON/WOMEN/SAREE"));
    assert.ok(folders.indexOf("ANGKON/CATEGORIES/WOMEN") > folders.indexOf("ANGKON/CATEGORIES/WOMEN/SAREE"));
  });

  test("a folder a remaining category still maps to is never returned", () => {
    const twin = { id: 40, name: "Women", slug: "WOMEN", parent: 0 };
    assert.deepEqual(foldersOwnedByDeletedCategories([...ALL, twin], [40]), []);
  });
});

describe("deleteCategorySafely", () => {
  let restore: () => void;
  beforeEach(() => {
    restore = useFakeConnection();
  });
  afterEach(() => restore());

  type Op = { updateOne: { filter: unknown; update: { $set: { categories: { id: number }[] } } } };

  function wire(
    t: { mock: { method: typeof test.mock.method } },
    products: { _id: string; id: number; categories: { id: number; name: string; slug: string; parent?: number }[] }[]
  ) {
    const calls = { bulk: [] as Op[], deletedIds: [] as number[], productDeletes: 0, audit: [] as unknown[] };
    const byId = (id: number) => ALL.find((c) => c.id === id) ?? null;

    t.mock.method(Category, "findOne", (filter: Record<string, unknown>) => {
      if (filter.systemKey) return query({ ...UNCATEGORIZED, save: async () => undefined });
      if (filter.slug) return query(ALL.find((c) => c.slug === filter.slug) ?? null);
      if (typeof filter.id === "number") return query(byId(filter.id));
      return query(null);
    });
    t.mock.method(Category, "find", (filter: Record<string, unknown>) => {
      const ids = (filter?.id as { $in?: number[] } | undefined)?.$in;
      return query(ids ? ALL.filter((c) => ids.includes(c.id)) : ALL);
    });
    t.mock.method(Category, "deleteMany", (filter: { id: { $in: number[] } }) => {
      calls.deletedIds = filter.id.$in;
      return query({ deletedCount: filter.id.$in.length });
    });
    t.mock.method(Category, "exists", () => query(null));
    t.mock.method(Product, "find", () => query(products));
    t.mock.method(Product, "exists", () => query(null));
    t.mock.method(Product, "bulkWrite", async (ops: Op[]) => {
      calls.bulk.push(...ops);
      return { modifiedCount: ops.length };
    });
    t.mock.method(Product, "deleteMany", () => {
      calls.productDeletes += 1;
      return query({ deletedCount: 0 });
    });
    t.mock.method(AdminAuditLog, "create", async (doc: unknown) => {
      calls.audit.push(doc);
      return doc;
    });
    t.mock.method(Settings, "findOneAndUpdate", () => query(null));
    t.mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => undefined,
    }));
    return calls;
  }

  const nextCategories = (calls: { bulk: Op[] }, index: number) =>
    calls.bulk[index].updateOne.update.$set.categories.map((c) => c.id);

  test("products left with no category go to Uncategorized; others keep their categories", async (t) => {
    const calls = wire(t, [
      { _id: "p1", id: 1, categories: [ref(SAREE)] },
      { _id: "p2", id: 2, categories: [ref(SAREE), ref(MEN)] },
    ]);

    const result = await deleteCategorySafely({ id: 11, actor: "admin" });

    assert.equal(result.ok, true);
    assert.deepEqual(nextCategories(calls, 0), [1999], "orphan goes to Uncategorized");
    assert.deepEqual(nextCategories(calls, 1), [20], "keeps Men, not moved to Uncategorized");
    assert.deepEqual(calls.deletedIds, [11]);
    assert.equal(calls.productDeletes, 0, "never deletes products");
    if (result.ok) {
      assert.equal(result.stats.movedToUncategorized, 1);
      assert.equal(result.stats.reassignedTo, null);
      // Cloudinary is never called in tests; the counters are still reported.
      assert.equal(result.stats.imagesMoved, 0);
      assert.deepEqual(result.stats.foldersRemoved, []);
    }
    assert.equal(calls.audit.length, 1);
  });

  test("reassign mode moves orphaned products to the chosen category", async (t) => {
    const calls = wire(t, [{ _id: "p1", id: 1, categories: [ref(SAREE)] }]);

    const result = await deleteCategorySafely({ id: 11, mode: "reassign", destinationId: 20, actor: "admin" });

    assert.equal(result.ok, true);
    assert.deepEqual(nextCategories(calls, 0), [20]);
    if (result.ok) assert.equal(result.stats.reassignedTo?.slug, "men");
  });

  test("a stale reference that only matches by slug is removed too", async (t) => {
    const calls = wire(t, [{ _id: "p1", id: 1, categories: [{ id: 999, name: "Saree", slug: "saree" }, ref(MEN)] }]);

    const result = await deleteCategorySafely({ id: 11, actor: "admin" });

    assert.equal(result.ok, true);
    assert.deepEqual(nextCategories(calls, 0), [20]);
  });

  test("the Uncategorized category itself cannot be deleted", async (t) => {
    const calls = wire(t, []);
    const result = await deleteCategorySafely({ id: 1999, actor: "admin" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 409);
    assert.deepEqual(calls.deletedIds, []);
  });

  test("a parent with sub-categories needs an explicit cascade", async (t) => {
    const calls = wire(t, []);
    const refused = await deleteCategorySafely({ id: 10, actor: "admin" });
    assert.equal(refused.ok, false);
    if (!refused.ok) assert.equal(refused.status, 409);
    assert.deepEqual(calls.deletedIds, []);

    const cascaded = await deleteCategorySafely({ id: 10, cascade: true, actor: "admin" });
    assert.equal(cascaded.ok, true);
    assert.deepEqual(calls.deletedIds.sort(), [10, 11]);
  });

  test("reassigning into the deleted branch or with no destination is refused", async (t) => {
    wire(t, []);
    const own = await deleteCategorySafely({ id: 10, cascade: true, mode: "reassign", destinationId: 11, actor: "admin" });
    assert.equal(own.ok, false);
    if (!own.ok) assert.equal(own.status, 400);

    const none = await deleteCategorySafely({ id: 11, mode: "reassign", actor: "admin" });
    assert.equal(none.ok, false);
    if (!none.ok) assert.equal(none.status, 400);
  });

  test("an unknown category answers 404", async (t) => {
    wire(t, []);
    const result = await deleteCategorySafely({ id: 4242, actor: "admin" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 404);
  });
});

describe("image reference check", () => {
  test("an image used only by a category is still referenced", async (t) => {
    t.mock.method(Product, "exists", () => query(null));
    t.mock.method(Category, "exists", () => query({ _id: "c1" }));
    assert.equal(await isImageStillReferenced("https://res.cloudinary.com/x/a.webp"), true);
  });

  test("an image nobody uses is free to delete, and exclusions reach both queries", async (t) => {
    const filters: Record<string, unknown>[] = [];
    t.mock.method(Product, "exists", (f: Record<string, unknown>) => {
      filters.push(f);
      return query(null);
    });
    t.mock.method(Category, "exists", (f: Record<string, unknown>) => {
      filters.push(f);
      return query(null);
    });
    assert.equal(
      await isImageStillReferenced("https://res.cloudinary.com/x/a.webp", { exceptProductIds: [5], exceptCategoryIds: [7] }),
      false
    );
    assert.deepEqual(filters[0].id, { $nin: [5] });
    assert.deepEqual(filters[1].id, { $nin: [7] });
    assert.equal(await isFolderStillReferenced("ANGKON/PRODUCTS/WOMEN"), false);
  });
});

describe("wiring", () => {
  const read = (p: string) => fs.readFileSync(p, "utf8");

  test("deletion moves product images to the new folder and removes the old empty folders", () => {
    const src = read("src/server/categories/category-deletion.ts");
    assert.ok(src.includes("await syncSingleProductAssetFolders({"), "images follow the product to its new category");
    assert.ok(src.includes("categories: next,"), "the move uses the product's new categories");
    assert.ok(src.includes("deleteCloudinaryFolderIfEmpty(folder, { walkUp: false, minDepth: 2 })"), "top-level category folder can go once empty");
    assert.ok(src.indexOf("3b. Move each product") < src.indexOf("3c. Remove the deleted categories"), "folders are removed after the images moved out");
  });

  test("the delete route uses safe deletion and never deletes products", () => {
    const route = read("src/app/api/admin/categories/route.ts");
    assert.ok(route.includes("deleteCategorySafely"));
    assert.ok(!route.includes("deleteAdminCategoryHierarchy"));
    const service = read("src/server/categories/services/category.service.ts");
    assert.ok(!service.includes("delete_products"), "the product-deleting mode is gone");
  });

  test("the delete dialog offers Uncategorized or another category, never product deletion", () => {
    const modal = read("src/app/admin/categories/DeleteConfirmModal.tsx");
    assert.ok(modal.includes('useState<"uncategorized" | "reassign">("uncategorized")'));
    assert.ok(!modal.includes("delete_products"));
    assert.ok(modal.includes("!c.isSystem"), "Uncategorized is not offered as a destination");
  });

  test("shoppers never see Uncategorized and admins cannot rename or move it", () => {
    assert.ok(read("src/server/categories/catalog-cache.ts").includes("filter((c) => !isUncategorizedCategory(c))"));
    const admin = read("src/server/categories/services/category-admin.service.ts");
    assert.ok(admin.includes("cannot be renamed, moved or deactivated"));
    assert.ok(admin.includes("cannot be moved."));
  });

  test("every image cleanup checks categories as well as products", () => {
    for (const file of [
      "src/app/api/admin/products/[id]/route.ts",
      "src/server/products/services/product.service.ts",
      "src/server/categories/services/category-admin.service.ts",
    ]) {
      assert.ok(read(file).includes("isImageStillReferenced"), file);
    }
  });

  test("an image the admin removes or replaces is really deleted from Cloudinary", () => {
    const product = read("src/app/api/admin/products/[id]/route.ts");
    assert.ok(product.includes("deleteFromCloudinary(oldSrc, { forceConfirmed: true })"), "removed product image");
    const category = read("src/server/categories/services/category-admin.service.ts");
    assert.ok(
      category.includes("deleteFromCloudinary(oldCategory.image.src, { forceConfirmed: true })"),
      "replaced category image",
    );
    const upload = read("src/app/api/admin/upload/route.ts");
    assert.ok(upload.includes("deleteFromCloudinary(cleanPublicId, { forceConfirmed: true })"), "discarded upload");
  });
});
