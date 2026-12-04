import type { WooProduct } from "@/types/product";
import { filterStaticCatalog, findStaticProduct, type ProductQuery } from "@/lib/storefront/static-catalog";
import { getProductBySlug, getProducts, getRelatedProducts } from "./products";

/**
 * Storefront reads for Server Components. Same data as `./products`, but a
 * database failure falls back to the bundled catalog snapshot so a page still
 * renders instead of erroring.
 */
export async function getStorefrontProducts(query: ProductQuery = {}): Promise<WooProduct[]> {
  try {
    return await getProducts(query);
  } catch {
    return filterStaticCatalog(query);
  }
}

export async function getStorefrontProductBySlug(slug: string): Promise<WooProduct | null> {
  try {
    return await getProductBySlug(slug);
  } catch {
    return findStaticProduct(slug);
  }
}

export async function getStorefrontRelatedProducts(product: WooProduct, limit = 4): Promise<WooProduct[]> {
  return getRelatedProducts(product, limit);
}
