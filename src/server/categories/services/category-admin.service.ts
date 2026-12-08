import { isProtectedCategory } from "@/lib/categories/system";
import fs from "fs";
import path from "path";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";
import { deleteFromCloudinary } from "@/server/integrations/cloudinary";
import { isCloudinaryUrl } from "@/lib/cloudinary/cloudinary-delivery";
import { getPublicCloudinaryDeliveryDomain } from "@/lib/public-env";
import { publishCatalogChange } from "@/server/catalog/catalog-sync";
import { serviceReply, type ServiceResult } from "@/server/http/service-result";
import { invalidateCategoriesCache } from "../catalog-cache";
import { cleanCategoryInput } from "../category-input";
import {
  syncCloudinaryAssetFoldersForCategories,
  syncProductCategoryRefs,
  syncSingleProductAssetFolders,
} from "../category-sync";
import { isImageStillReferenced } from "@/server/catalog/image-references";

/**
 * Admin category edits behind /api/admin/categories/[id], /move-products,
 * /relocate and /reorder. Each use case updates MongoDB, keeps
 * src/data/real-categories.json in step, refreshes the category copies stored
 * on products, reconciles Cloudinary asset folders and publishes a catalog
 * change. The route has already checked the admin session.
 */

const REAL_CATEGORIES_JSON = () => path.resolve(process.cwd(), "src/data/real-categories.json");
const LOOP_ERROR = "A category cannot be placed inside itself or its own sub-category.";

/** PATCH/PUT /api/admin/categories/[id]: edit one category, found by numeric id or slug. */
export async function updateAdminCategory(
  id: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any
): Promise<ServiceResult> {
  if (!id) return serviceReply({ message: "ID required" }, { status: 400 });

  const numericId = parseInt(id, 10);
  const query = isNaN(numericId) ? { slug: id } : { id: numericId };

  const oldCategory = await Category.findOne(query);
  if (!oldCategory) {
    return serviceReply({ error: "Category not found" }, { status: 404 });
  }

  const input = cleanCategoryInput(body);

  // System categories (Uncategorized) are application-managed: their identity
  // and position can never be changed from the admin UI.
  if (isProtectedCategory(oldCategory)) {
    const touchesIdentity =
      (input.name !== undefined && input.name !== oldCategory.name) ||
      (input.slug !== undefined && input.slug !== oldCategory.slug) ||
      (input.parent !== undefined && Number(input.parent) !== (oldCategory.parent ?? 0)) ||
      input.is_active === false;
    if (touchesIdentity) {
      return serviceReply(
        { error: "The system Uncategorized category cannot be renamed, moved or deactivated." },
        { status: 409 }
      );
    }
  }

  if (input.image && (!input.image.id || input.image.id === 0)) {
    const parsedId = Number(oldCategory.image?.id);
    input.image.id = Number.isFinite(parsedId) && parsedId > 0 ? parsedId : 300000 + Number(oldCategory.id);
  }

  if (input.linked_parents) {
    input.linked_parents = input.linked_parents.filter((pid) => pid !== oldCategory.id);
  }

  if (input.name === "") {
    return serviceReply({ error: "Category name cannot be empty." }, { status: 400 });
  }
  if (input.slug && input.slug !== oldCategory.slug && (await Category.exists({ slug: input.slug, id: { $ne: oldCategory.id } }))) {
    return serviceReply({ error: `The slug "${input.slug}" is already used by another category.` }, { status: 409 });
  }
  if (input.parent !== undefined && input.parent !== oldCategory.parent) {
    // A category can't be moved under itself or one of its own sub-categories.
    const all = await Category.find({}).select("id parent").lean();
    let cursor: number | undefined = input.parent;
    const seen = new Set<number>();
    while (cursor && !seen.has(cursor)) {
      if (cursor === oldCategory.id) {
        return serviceReply({ error: LOOP_ERROR }, { status: 400 });
      }
      seen.add(cursor);
      cursor = all.find((c) => c.id === cursor)?.parent;
    }
  }

  const updated = await Category.findOneAndUpdate(
    query,
    { $set: input },
    { returnDocument: "after" }
  );

  // Deferred cleanup: preserve previous category image until DB update succeeds and new image is verified
  if (
    updated &&
    input.image !== undefined &&
    oldCategory.image?.src &&
    isCloudinaryUrl(oldCategory.image.src, getPublicCloudinaryDeliveryDomain())
  ) {
    const newImgSrc = input.image?.src;
    if (!newImgSrc || newImgSrc !== oldCategory.image.src) {
      try {
        // A product or another category may share this asset; keep it then.
        if (!(await isImageStillReferenced(oldCategory.image.src, { exceptCategoryIds: [oldCategory.id] }))) {
          // The admin replaced or removed the image and saved: a confirmed action.
          await deleteFromCloudinary(oldCategory.image.src, { forceConfirmed: true });
        }
      } catch (cloudErr) {
        console.warn("Failed to delete previous category image from Cloudinary:", cloudErr);
      }
    }
  }

  // Synchronize to src/data/real-categories.json
  try {
    const jsonPath = REAL_CATEGORIES_JSON();
    if (fs.existsSync(jsonPath)) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
      const idx = raw.findIndex((c: { id?: number; slug?: string }) => c.id === oldCategory.id || c.slug === oldCategory.slug);
      if (idx >= 0) {
        raw[idx] = {
          ...raw[idx],
          ...body,
          id: oldCategory.id,
          ...(input.linked_parents !== undefined ? { linked_parents: input.linked_parents } : {}),
        };
        fs.writeFileSync(jsonPath, JSON.stringify(raw, null, 2), "utf-8");
      }
    }
  } catch (syncErr) {
    console.warn("Failed to sync category update to real-categories.json:", syncErr);
  }

  const refIds = Array.from(new Set([
    oldCategory.id,
    ...(oldCategory.linked_parents || []),
    ...(input.linked_parents || []),
  ]));
  await syncProductCategoryRefs(refIds);

  const parentChanged = input.parent !== undefined && input.parent !== oldCategory.parent;
  const slugChanged = Boolean(input.slug && input.slug !== oldCategory.slug);
  if (parentChanged || slugChanged) {
    const previousParentById = new Map<number, number>();
    const previousSlugById = new Map<number, string>();
    if (parentChanged) previousParentById.set(oldCategory.id, oldCategory.parent || 0);
    if (slugChanged && oldCategory.slug) previousSlugById.set(oldCategory.id, oldCategory.slug);
    await syncCloudinaryAssetFoldersForCategories([oldCategory.id], {
      previousParentById,
      previousSlugById,
    });
  }

  invalidateCategoriesCache();
  await publishCatalogChange();

  return serviceReply(updated, { status: 200 });
}

/** POST /api/admin/categories/move-products: move every product of one category to another. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function moveCategoryProducts(body: any): Promise<ServiceResult> {
  const { from, to } = body;
  if (!from || !to) {
    return serviceReply({ error: "from and to category IDs are required" }, { status: 400 });
  }
  if (from === to) {
    return serviceReply({ ok: true, moved: 0 });
  }

  const targetCategory = await Category.findOne({ id: Number(to) }).lean();
  if (!targetCategory) {
    return serviceReply({ error: "Target category not found" }, { status: 404 });
  }

  // Find all products in source category
  const products = await Product.find({ "categories.id": Number(from) });

  let moved = 0;
  for (const prod of products) {
    const filteredCategories = (prod.categories || []).filter((c) => c.id !== Number(from));
    const hasTarget = filteredCategories.some((c) => c.id === targetCategory.id);
    if (!hasTarget) {
      filteredCategories.push({
        id: targetCategory.id,
        name: targetCategory.name,
        slug: targetCategory.slug,
        parent: targetCategory.parent || 0,
      });
    }
    prod.categories = filteredCategories;
    await prod.save();
    await syncSingleProductAssetFolders({
      id: prod.id,
      slug: prod.slug,
      categories: prod.categories,
      images: prod.images,
    });
    moved++;
  }

  await publishCatalogChange();

  return serviceReply({ ok: true, moved, total: products.length });
}

/** POST /api/admin/categories/relocate: move one category under a new parent at a position. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function relocateCategory(body: any): Promise<ServiceResult> {
  const { id, parent, index } = body;

  if (!id || parent === undefined) {
    return serviceReply({ error: "id and parent are required" }, { status: 400 });
  }

  const numId = Number(id);
  const numParent = Number(parent);

  if (numId === numParent) {
    return serviceReply({ error: "Cannot make category a child of itself" }, { status: 400 });
  }

  // Prevent circular hierarchy
  if (numParent !== 0) {
    const allCategories = await Category.find({}).select("id parent").lean();
    const parentMap = new Map<number, number>(allCategories.map((c) => [c.id, c.parent || 0]));
    let cursor = numParent;
    const seen = new Set<number>();
    while (cursor && cursor !== 0) {
      if (cursor === numId) {
        return serviceReply({ error: LOOP_ERROR }, { status: 400 });
      }
      if (seen.has(cursor)) break;
      seen.add(cursor);
      cursor = parentMap.get(cursor) || 0;
    }
  }

  const existingCat = await Category.findOne({ id: numId }).select("id parent slug isSystem systemKey").lean();
  if (!existingCat) {
    return serviceReply({ error: "Category not found" }, { status: 404 });
  }
  if (isProtectedCategory(existingCat)) {
    return serviceReply({ error: "The system Uncategorized category cannot be moved." }, { status: 409 });
  }
  if (numParent !== 0) {
    const newParent = await Category.findOne({ id: numParent }).select("id slug isSystem systemKey").lean();
    if (isProtectedCategory(newParent)) {
      return serviceReply({ error: "Categories cannot be placed under the system Uncategorized category." }, { status: 409 });
    }
  }

  const updated = await Category.findOneAndUpdate(
    { id: numId },
    {
      $set: { parent: numParent, menu_order: Number(index || 0) },
      $pull: { linked_parents: { $in: [numParent, 0, numId] } },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    return serviceReply({ error: "Category not found" }, { status: 404 });
  }

  try {
    const jsonPath = REAL_CATEGORIES_JSON();
    if (fs.existsSync(jsonPath)) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
      const idx = raw.findIndex((c: { id?: number }) => c.id === numId);
      if (idx >= 0) {
        raw[idx].parent = numParent;
        raw[idx].menu_order = Number(index || 0);
        if (Array.isArray(raw[idx].linked_parents)) {
          raw[idx].linked_parents = raw[idx].linked_parents.filter(
            (pid: number) => pid !== numParent && pid !== 0 && pid !== numId
          );
        }
        fs.writeFileSync(jsonPath, JSON.stringify(raw, null, 2), "utf-8");
      }
    }
  } catch {
    // ignore
  }

  // Update category metadata snapshots in MongoDB and reconcile Cloudinary Media Library folders (`asset_folder`) without altering URLs
  await syncProductCategoryRefs([numId]);
  const previousParentById = new Map<number, number>();
  if (Number(existingCat.parent || 0) !== numParent) {
    previousParentById.set(numId, Number(existingCat.parent || 0));
  }
  const cloudinarySync = await syncCloudinaryAssetFoldersForCategories([numId], {
    previousParentById,
  });
  invalidateCategoriesCache();
  await publishCatalogChange();

  return serviceReply({ ok: true, category: updated, cloudinarySync });
}

interface ReorderItem {
  id: number;
  menu_order: number;
  parent?: number;
}

/** POST /api/admin/categories/reorder: save the order (and optionally the parent) of many categories. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function reorderCategories(body: any): Promise<ServiceResult> {
  const items: ReorderItem[] = Array.isArray(body?.items)
    ? body.items
    : Array.isArray(body)
    ? body
    : [];

  if (items.length === 0) {
    return serviceReply({ error: "No items provided for reordering" }, { status: 400 });
  }

  // Refuse any change that would create a loop (a category inside itself or its own descendant).
  const existing = await Category.find({}).select("id parent").lean();
  const originalParentOf = new Map<number, number>(existing.map((c) => [c.id, c.parent || 0]));
  const parentOf = new Map<number, number>(originalParentOf);
  for (const it of items) {
    if (it.parent !== undefined) parentOf.set(Number(it.id), Number(it.parent) || 0);
  }
  for (const it of items) {
    if (it.parent === undefined) continue;
    let cursor = Number(it.parent) || 0;
    const seen = new Set<number>([Number(it.id)]);
    while (cursor) {
      if (seen.has(cursor)) {
        return serviceReply({ error: LOOP_ERROR }, { status: 400 });
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor) || 0;
    }
  }

  // 1. Bulk write to MongoDB for instant atomic update
  const bulkOps = items.map((item) => {
    const numId = Number(item.id);
    const updateDoc: Record<string, unknown> = {
      $set: {
        menu_order: Number(item.menu_order),
        ...(item.parent !== undefined ? { parent: Number(item.parent) } : {}),
      },
    };
    if (item.parent !== undefined) {
      updateDoc.$pull = {
        linked_parents: { $in: [Number(item.parent), 0, numId] },
      };
    }
    return {
      updateOne: {
        filter: { id: numId },
        update: updateDoc,
      },
    };
  });

  await Category.bulkWrite(bulkOps);

  // 2. Synchronize src/data/real-categories.json
  try {
    const jsonPath = REAL_CATEGORIES_JSON();
    if (fs.existsSync(jsonPath)) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
      const orderMap = new Map<number, ReorderItem>();
      items.forEach((it) => orderMap.set(Number(it.id), it));

      let updated = false;
      raw.forEach((cat: { id?: number; menu_order?: number; parent?: number; linked_parents?: number[] }) => {
        const match = orderMap.get(Number(cat.id));
        if (match) {
          cat.menu_order = match.menu_order;
          if (match.parent !== undefined) {
            cat.parent = match.parent;
            if (Array.isArray(cat.linked_parents)) {
              cat.linked_parents = cat.linked_parents.filter(
                (pid) => pid !== match.parent && pid !== 0 && pid !== cat.id
              );
            }
          }
          updated = true;
        }
      });

      if (updated) {
        fs.writeFileSync(jsonPath, JSON.stringify(raw, null, 2), "utf-8");
      }
    }
  } catch (err) {
    console.warn("Failed to update real-categories.json in bulk reorder:", err);
  }

  // 3. Clear memory cache, refresh product category metadata, and reconcile Cloudinary Media Library folders without altering URLs
  const changedCategoryIds = items.map((i: { id: number }) => Number(i.id));
  await syncProductCategoryRefs(changedCategoryIds);

  const previousParentById = new Map<number, number>();
  const parentChangedIds: number[] = [];
  for (const item of items) {
    const numId = Number(item.id);
    if (item.parent !== undefined) {
      const oldParent = originalParentOf.get(numId) || 0;
      if (oldParent !== Number(item.parent)) {
        previousParentById.set(numId, oldParent);
        parentChangedIds.push(numId);
      }
    }
  }

  const cloudinarySync =
    parentChangedIds.length > 0
      ? await syncCloudinaryAssetFoldersForCategories(parentChangedIds, { previousParentById })
      : undefined;

  invalidateCategoriesCache();
  await publishCatalogChange();

  return serviceReply(
    {
      success: true,
      message: `Successfully reordered ${items.length} categories`,
      count: items.length,
      ...(cloudinarySync ? { cloudinarySync } : {}),
    },
    { status: 200 }
  );
}
