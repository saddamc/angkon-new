import { getDbCategories, getDbCategoryBySlug } from "@/server/categories/catalog-cache";
import type { WooCategory } from "@/types/product";
import type { CategoryNode } from "@/types/catalog";

export async function getCategories(): Promise<WooCategory[]> {
  return await getDbCategories();
}

export async function getCategoryBySlug(slug: string): Promise<WooCategory | null> {
  return await getDbCategoryBySlug(slug);
}

import { buildCategoryTree } from "@/server/categories/catalog-queries";

export async function getCategoryTree(): Promise<CategoryNode[]> {
  const flat = await getDbCategories();
  return buildCategoryTree(flat);
}
