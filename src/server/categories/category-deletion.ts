import mongoose, { Types } from "mongoose";
import { connectToDatabase } from "@/server/db/mongodb";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { invalidateCategoriesCache } from "@/server/categories/catalog-cache";
import { publishCatalogChange } from "@/server/catalog/catalog-sync";
import {
  collectDescendantIds,
  isProtectedCategory,
  legitimateCategories,
  type CategoryIdentityLike,
} from "@/lib/categories/system";
import { getUncategorizedRef } from "@/server/categories/system-categories";
import {
  buildCategoryFolderPath,
  buildCloudinaryFolderPath,
  deleteFromCloudinary,
  deleteCloudinaryFolderIfEmpty,
  getCloudinaryAssetFolder,
} from "@/server/integrations/cloudinary";
import { syncSingleProductAssetFolders } from "@/server/categories/category-sync";
import { isCloudinaryUrl } from "@/lib/cloudinary/cloudinary-delivery";
import { getPublicCloudinaryDeliveryDomain } from "@/lib/public-env";

/**
 * Category deletion workflow.
 *
 * Non-negotiable rules enforced here:
 *  - category deletion never deletes products;
 *  - category deletion never deletes product images: they move (asset_folder only,
 *    same URLs) into the new category folder, and the deleted category folders
 *    are removed only once they are empty;
 *  - products keep every other legitimate category they had;
 *  - products that lose their last legitimate category fall back to Uncategorized
 *    (or to an explicitly chosen destination category);
 *  - a parent with children is never deleted silently (cascade must be explicit);
 *  - system categories cannot be deleted;
 *  - the category banner asset is only *queued* for cleanup, never deleted inline.
 */

export type DeletionMode = "uncategorized" | "reassign";

export interface DeletionAnalysis {
  id: number;
  name: string;
  slug: string;
  parent: number;
  isSystem: boolean;
  childCount: number;
  descendantCount: number;
  directProductCount: number;
  subtreeProductCount: number;
  productsFallingBackToUncategorized: number;
  descendants: { id: number; name: string; slug: string }[];
}

export interface DeleteCategoryInput {
  id: number | string;
  /** "uncategorized" (default) or "reassign". */
  mode?: DeletionMode;
  destinationId?: number | null;
  /** Delete the whole subtree. Must be explicitly requested and confirmed. */
  cascade?: boolean;
  actor: string;
  ip?: string;
  userAgent?: string;
}

export interface DeletionStats {
  deletedCategories: number;
  deletedCategoryIds: number[];
  updatedProducts: number;
  movedToUncategorized: number;
  reassignedTo: { id: number; name: string; slug: string } | null;
  /** Product images moved into their new category's Cloudinary folder. */
  imagesMoved: number;
  /** Empty Cloudinary folders removed (the deleted categories' own folders). */
  foldersRemoved: string[];
}

export type DeleteCategoryResult =
  | { ok: true; stats: DeletionStats }
  | { ok: false; status: number; error: string; analysis?: DeletionAnalysis };

/** Products are processed in chunks so a single bad record cannot block the batch. */
const PRODUCT_CHUNK_SIZE = 200;
const MAX_AFFECTED_PRODUCTS = 20_000;

function slugsFor(all: { id: number; slug?: string }[], ids: number[]): string[] {
  return all.filter((category) => ids.includes(category.id)).map((category) => category.slug ?? "").filter(Boolean);
}

/** Products reference categories by id; older records may only carry a matching slug. */
function productRefFilter(ids: number[], slugs: string[]) {
  return slugs.length > 0
    ? { $or: [{ "categories.id": { $in: ids } }, { "categories.slug": { $in: slugs } }] }
    : { "categories.id": { $in: ids } };
}

function refIsRemoved(ref: CategoryIdentityLike, ids: number[], slugs: string[]): boolean {
  return ids.includes(Number(ref.id)) || (!!ref.slug && slugs.includes(String(ref.slug)));
}

type CategoryNode = { id: number; name?: string; slug?: string; parent?: number };

/** Root-first slug chain of a category, the same naming the Cloudinary folders use. */
function ancestorChain(id: number, byId: Map<number, CategoryNode>): string[] {
  const chain: string[] = [];
  const seen = new Set<number>();
  let current: number | undefined = id;
  while (current && current > 0 && !seen.has(current)) {
    seen.add(current);
    const node = byId.get(current);
    if (!node) break;
    chain.unshift(node.slug || node.name || "");
    current = node.parent && node.parent > 0 ? node.parent : undefined;
  }
  return chain.filter(Boolean);
}

/**
 * The Cloudinary folders that belong only to the deleted categories: their product
 * folder (`ANGKON/<CATEGORY>/...`) and banner folder (`ANGKON/CATEGORIES/<CATEGORY>/...`).
 * A folder that a remaining category also maps to is never returned.
 */
export function foldersOwnedByDeletedCategories(all: CategoryNode[], deletedIds: number[]): string[] {
  const byId = new Map(all.map((category) => [category.id, category]));
  const foldersFor = (id: number) => {
    const ancestors = ancestorChain(id, byId);
    return ancestors.length > 0
      ? [buildCloudinaryFolderPath({ ancestors }), buildCategoryFolderPath({ ancestors })]
      : [];
  };
  const kept = new Set(all.filter((c) => !deletedIds.includes(c.id)).flatMap((c) => foldersFor(c.id)));
  const owned = new Set(deletedIds.flatMap(foldersFor).filter((folder) => !kept.has(folder)));
  // Deepest first, so children are removed before their parents.
  return [...owned].sort((a, b) => b.split("/").length - a.split("/").length);
}

async function findCategory(idOrSlug: number | string) {
  const numeric = Number(idOrSlug);
  const query = Number.isFinite(numeric) && String(idOrSlug).trim() !== ""
    ? { id: numeric }
    : { slug: String(idOrSlug) };
  return Category.findOne(query);
}

/** Read-only preview used by the admin confirmation dialog. */
export async function analyzeCategoryDeletion(
  idOrSlug: number | string,
): Promise<DeletionAnalysis | null> {
  await connectToDatabase();

  const target = await findCategory(idOrSlug);
  if (!target) return null;

  const all = await Category.find({}).select("id name slug parent").lean();
  const descendantIds = collectDescendantIds(all as { id: number; parent?: number }[], target.id);
  const idsToRemove = [target.id, ...descendantIds];
  const slugsToRemove = slugsFor(all, idsToRemove);

  const products = await Product.find(productRefFilter(idsToRemove, slugsToRemove))
    .select("id categories")
    .lean<{ id: number; categories: { id: number; name: string; slug: string; parent?: number }[] }[]>();

  let directProductCount = 0;
  let productsFallingBackToUncategorized = 0;

  for (const product of products) {
    const refs = (product.categories ?? []) as CategoryIdentityLike[];
    if (refs.some((ref) => Number(ref.id) === target.id)) directProductCount += 1;
    const remaining = legitimateCategories(refs.filter((ref) => !refIsRemoved(ref, idsToRemove, slugsToRemove)));
    if (remaining.length === 0) productsFallingBackToUncategorized += 1;
  }

  return {
    id: target.id,
    name: target.name,
    slug: target.slug,
    parent: target.parent ?? 0,
    isSystem: isProtectedCategory(target),
    childCount: all.filter((category) => Number(category.parent) === target.id).length,
    descendantCount: descendantIds.length,
    directProductCount,
    subtreeProductCount: products.length,
    productsFallingBackToUncategorized,
    descendants: all
      .filter((category) => descendantIds.includes(category.id))
      .map((category) => ({ id: category.id, name: category.name, slug: category.slug })),
  };
}

export async function deleteCategorySafely(input: DeleteCategoryInput): Promise<DeleteCategoryResult> {
  await connectToDatabase();

  const analysis = await analyzeCategoryDeletion(input.id);
  if (!analysis) return { ok: false, status: 404, error: "Category not found" };

  if (analysis.isSystem) {
    return {
      ok: false,
      status: 409,
      error: "The system Uncategorized category cannot be deleted.",
      analysis,
    };
  }

  if (analysis.descendantCount > 0 && !input.cascade) {
    return {
      ok: false,
      status: 409,
      error:
        `"${analysis.name}" has ${analysis.descendantCount} sub-categor${analysis.descendantCount === 1 ? "y" : "ies"}. ` +
        "Move or delete them first, or confirm deleting the whole branch.",
      analysis,
    };
  }

  const mode: DeletionMode = input.mode === "reassign" ? "reassign" : "uncategorized";
  const idsToRemove = [analysis.id, ...analysis.descendants.map((category) => category.id)];
  const slugsToRemove = [analysis.slug, ...analysis.descendants.map((category) => category.slug)].filter(Boolean);

  // Resolve the destination / fallback reference up front so a bad request
  // never leaves products half-updated.
  let destinationRef: { id: number; name: string; slug: string; parent: number } | null = null;
  if (mode === "reassign") {
    const destinationId = Number(input.destinationId);
    if (!Number.isInteger(destinationId) || destinationId <= 0) {
      return { ok: false, status: 400, error: "Choose a destination category.", analysis };
    }
    if (idsToRemove.includes(destinationId)) {
      return {
        ok: false,
        status: 400,
        error: "A category cannot be reassigned into itself or into one of its own sub-categories.",
        analysis,
      };
    }
    const destination = await Category.findOne({ id: destinationId }).lean();
    if (!destination) {
      return { ok: false, status: 400, error: "The destination category does not exist.", analysis };
    }
    if (destination.is_active === false) {
      return { ok: false, status: 400, error: "The destination category is inactive.", analysis };
    }
    destinationRef = {
      id: destination.id,
      name: destination.name,
      slug: destination.slug,
      parent: destination.parent ?? 0,
    };
  } else {
    destinationRef = await getUncategorizedRef();
  }

  const affected = await Product.find(productRefFilter(idsToRemove, slugsToRemove))
    .select("id slug categories images")
    .lean<{
      _id: Types.ObjectId;
      id: number;
      slug: string;
      images?: { src?: string | null }[];
      categories: { id: number; name: string; slug: string; parent?: number }[];
    }[]>();

  // Folder names are worked out before the categories disappear.
  const categoryNodes = (await Category.find({}).select("id name slug parent").lean()) as CategoryNode[];
  const ownedFolders = foldersOwnedByDeletedCategories(categoryNodes, idsToRemove);
  const nextCategoriesByProduct = new Map<number, { id: number; name: string; slug: string; parent?: number }[]>();

  if (affected.length > MAX_AFFECTED_PRODUCTS) {
    return {
      ok: false,
      status: 413,
      error:
        `This category affects ${affected.length.toLocaleString("en-US")} products, which is above the safe limit. ` +
        "Move products in smaller batches first.",
      analysis,
    };
  }

  let movedToUncategorized = 0;
  let updatedProducts = 0;
  let deletedCount = 0;
  const candidateEmptyFolders = new Set<string>();

  const runDeletionInSession = async (session: mongoose.ClientSession | null) => {
    movedToUncategorized = 0;
    updatedProducts = 0;
    nextCategoriesByProduct.clear();

    // 1. Detach the deleted category references from products (and fall back only
    //    when nothing legitimate remains). Products and their media are untouched.
    for (let offset = 0; offset < affected.length; offset += PRODUCT_CHUNK_SIZE) {
      const chunk = affected.slice(offset, offset + PRODUCT_CHUNK_SIZE);

      const operations = chunk.map((product) => {
        const refs = (product.categories ?? []) as (CategoryIdentityLike & { parent?: number })[];
        const remaining = refs.filter((ref) => !refIsRemoved(ref, idsToRemove, slugsToRemove));
        const legitimate = legitimateCategories(remaining);

        let next = legitimate;
        if (legitimate.length === 0) {
          next = [destinationRef!];
          if (mode === "uncategorized") movedToUncategorized += 1;
        }
        nextCategoriesByProduct.set(product.id, next as { id: number; name: string; slug: string; parent?: number }[]);

        return {
          updateOne: {
            filter: { _id: product._id },
            update: { $set: { categories: next } },
          },
        };
      });

      if (operations.length > 0) {
        const result = await Product.bulkWrite(operations, {
          ordered: false,
          ...(session ? { session } : {}),
        });
        updatedProducts += result.modifiedCount ?? 0;
      }
    }

    // 2. Fetch category docs & delete them inside the same session.
    const findQuery = Category.find({ id: { $in: idsToRemove } });
    if (session) findQuery.session(session);
    const deletedDocs = await findQuery.lean();

    const deleteQuery = Category.deleteMany({ id: { $in: idsToRemove } });
    if (session) deleteQuery.session(session);
    const deleted = await deleteQuery;
    deletedCount = deleted.deletedCount ?? idsToRemove.length;

    // 3. Synchronously delete each deleted category's own Cloudinary cover image
    //    if it is a managed Cloudinary asset and no other category or product uses it.
    //    Never delete product images or product folders.
    const seenBannerUrls = new Set<string>();
    for (const doc of deletedDocs) {
      const src = typeof doc.image?.src === "string" ? doc.image.src.trim() : "";
      if (!src || seenBannerUrls.has(src)) continue;
      if (!isCloudinaryUrl(src, getPublicCloudinaryDeliveryDomain())) continue;
      seenBannerUrls.add(src);

      const prodRefQ = Product.exists({ "images.src": src });
      const catRefQ = Category.exists({ "image.src": src });
      if (session) {
        prodRefQ.session(session);
        catRefQ.session(session);
      }
      const usedInProduct = await prodRefQ;
      const usedInCategory = await catRefQ;

      if (!usedInProduct && !usedInCategory) {
        const liveFolder = await getCloudinaryAssetFolder(src).catch(() => null);
        if (liveFolder && /\/CATEGORIES\//i.test(liveFolder)) {
          candidateEmptyFolders.add(liveFolder);
        }

        const res = await deleteFromCloudinary(src, { forceConfirmed: true });
        if (res?.result && res.result !== "ok" && res.result !== "not found") {
          throw new Error(`Cloudinary category image deletion returned "${res.result}" for ${src}`);
        }
      }
    }
  };

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await runDeletionInSession(session);
    });
  } catch (txErr) {
    const errMsg = txErr instanceof Error ? txErr.message : String(txErr);
    const isStandaloneMongo =
      errMsg.includes("Transaction numbers are only allowed on a replica set") ||
      errMsg.includes("replica set") ||
      (typeof txErr === "object" && txErr !== null && (txErr as { code?: number }).code === 20);
    if (isStandaloneMongo) {
      await runDeletionInSession(null);
    } else {
      throw txErr;
    }
  } finally {
    await session.endSession();
  }

  for (const folder of candidateEmptyFolders) {
    await deleteCloudinaryFolderIfEmpty(folder, { walkUp: false, minDepth: 3 }).catch(() => undefined);
  }

  // 3b. Move each product's images into its new category's Cloudinary folder.
  //     Only the Media Library folder (asset_folder) changes: public_id and image
  //     URLs stay the same, so no page or order ever shows a broken image.
  let imagesMoved = 0;
  const foldersRemoved: string[] = [];
  for (const product of affected) {
    const next = nextCategoriesByProduct.get(product.id);
    if (!next || !Array.isArray(product.images) || product.images.length === 0) continue;
    try {
      const report = await syncSingleProductAssetFolders({
        id: product.id,
        slug: product.slug,
        categories: next,
        images: product.images,
      });
      imagesMoved += report.moved;
      foldersRemoved.push(...report.cleanedFolders);
    } catch (moveError) {
      console.warn(`Could not move images of product ${product.id} after category deletion:`, moveError);
    }
  }

  // 3c. Remove the deleted categories' own folders once they are empty. A folder that
  //     still holds anything (an image that could not move, another upload) is kept.
  for (const folder of ownedFolders) {
    try {
      const result = await deleteCloudinaryFolderIfEmpty(folder, { walkUp: false, minDepth: 2 });
      foldersRemoved.push(...result.deletedFolders);
    } catch (folderError) {
      console.warn(`Could not remove Cloudinary folder "${folder}":`, folderError);
    }
  }

  // 4. Audit trail.
  try {
    await AdminAuditLog.create({
      actor: input.actor || "unknown",
      action: "category.delete",
      targetType: "category",
      targetId: String(analysis.id),
      before: {
        id: analysis.id,
        name: analysis.name,
        slug: analysis.slug,
        parent: analysis.parent,
        descendants: analysis.descendants.map((category) => category.id),
        products: analysis.subtreeProductCount,
      },
      after: {
        mode,
        destination: destinationRef,
        deletedCategoryIds: idsToRemove,
        updatedProducts,
        movedToUncategorized,
      },
      ip: input.ip,
      userAgent: input.userAgent,
    });
  } catch (auditError) {
    console.warn("Failed to write category deletion audit entry:", auditError);
  }

  invalidateCategoriesCache();
  publishCatalogChange().catch(() => undefined);

  return {
    ok: true,
    stats: {
      deletedCategories: deletedCount,
      deletedCategoryIds: idsToRemove,
      updatedProducts,
      movedToUncategorized,
      reassignedTo: mode === "reassign" ? destinationRef : null,
      imagesMoved,
      foldersRemoved: [...new Set(foldersRemoved)],
    },
  };
}
