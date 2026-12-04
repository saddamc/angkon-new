import type { WooProduct } from "@/types/product";
import REAL_PRODUCTS from "@/data/real-products.json";

/**
 * Bundled product snapshot used as a last-resort fallback when the live
 * catalog (MongoDB on the server, /api/products in the browser) is unavailable.
 * Client-safe: no database access.
 */
export interface ProductQuery {
  page?: number;
  perPage?: number;
  search?: string;
  category?: string;
  onSale?: boolean;
  orderby?: "date" | "price" | "popularity" | "title";
  order?: "asc" | "desc";
}

const STATIC_CATALOG: WooProduct[] = REAL_PRODUCTS as unknown as WooProduct[];

export function filterStaticCatalog(query: ProductQuery = {}): WooProduct[] {
  const { page = 1, perPage = 12, search, category, onSale } = query;
  let list = [...STATIC_CATALOG];
  if (search) {
    const q = search.toLowerCase();
    list = list.filter((p) => p.name.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q));
  }
  if (category) {
    const catLower = category.toLowerCase();
    list = list.filter((p) =>
      p.categories.some((c) => c.slug.toLowerCase() === catLower || c.name.toLowerCase() === catLower)
    );
  }
  if (onSale) list = list.filter((p) => p.on_sale);
  return list.slice((page - 1) * perPage, page * perPage);
}

export function firstStaticProducts(count: number): WooProduct[] {
  return STATIC_CATALOG.slice(0, count);
}

export function findStaticProduct(slug: string): WooProduct | null {
  return STATIC_CATALOG.find((p) => p.slug === slug) ?? null;
}
