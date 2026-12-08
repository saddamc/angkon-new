import type { Types } from "mongoose";
import { Product } from "@/models/Product";
import { Category } from "@/models/Category";

/**
 * One rule for every Cloudinary cleanup: an image may be deleted only when no
 * product AND no category still points at it. Products and categories can share
 * an asset (for example a category banner picked from a product photo), so a
 * products-only check would leave a broken category image.
 *
 * Call after connectToDatabase().
 */
export interface ImageReferenceExclusions {
  /** Products being deleted or edited, by MongoDB `_id`. */
  exceptProductObjectIds?: Types.ObjectId[];
  /** Products being deleted, by numeric `id`. */
  exceptProductIds?: number[];
  /** Categories being deleted or edited, by numeric `id`. */
  exceptCategoryIds?: number[];
}

function productFilter(match: Record<string, unknown>, ex: ImageReferenceExclusions) {
  const filter: Record<string, unknown> = { ...match };
  if (ex.exceptProductObjectIds?.length) filter._id = { $nin: ex.exceptProductObjectIds };
  if (ex.exceptProductIds?.length) filter.id = { $nin: ex.exceptProductIds };
  return filter;
}

function categoryFilter(match: Record<string, unknown>, ex: ImageReferenceExclusions) {
  const filter: Record<string, unknown> = { ...match };
  if (ex.exceptCategoryIds?.length) filter.id = { $nin: ex.exceptCategoryIds };
  return filter;
}

/** True when any product image or category image still uses this exact URL. */
export async function isImageStillReferenced(
  src: string,
  exclusions: ImageReferenceExclusions = {}
): Promise<boolean> {
  const [usedByProduct, usedByCategory] = await Promise.all([
    Product.exists(productFilter({ "images.src": src }, exclusions)),
    Category.exists(categoryFilter({ "image.src": src }, exclusions)),
  ]);
  return Boolean(usedByProduct || usedByCategory);
}

const escapeRegex = (value: string) => value.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");

/** True when any product image or category image lives inside this Cloudinary folder. */
export async function isFolderStillReferenced(
  folder: string,
  exclusions: ImageReferenceExclusions = {}
): Promise<boolean> {
  const pattern = new RegExp(escapeRegex(folder));
  const [usedByProduct, usedByCategory] = await Promise.all([
    Product.exists(productFilter({ "images.src": pattern }, exclusions)),
    Category.exists(categoryFilter({ "image.src": pattern }, exclusions)),
  ]);
  return Boolean(usedByProduct || usedByCategory);
}
