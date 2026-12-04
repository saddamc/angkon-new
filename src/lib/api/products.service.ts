import type { WooProduct } from "@/types/product";
import { filterStaticCatalog, firstStaticProducts, type ProductQuery } from "@/lib/storefront/static-catalog";

export type { ProductQuery };

/**
 * Browser-side product reads through the public `/api/products` route.
 * Server Components use `@/server/products/storefront` instead.
 */
export const getProducts = async (query: ProductQuery = {}): Promise<WooProduct[]> => {
  const { page = 1, perPage = 12, search, category, onSale, orderby, order } = query;

  try {
    const params = new URLSearchParams({ page: String(page), perPage: String(perPage) });
    if (search) params.set("search", search);
    if (category) params.set("category", category);
    if (onSale) params.set("onSale", "true");
    if (orderby) params.set("orderby", orderby);
    if (order) params.set("order", order);

    const response = await fetch(`/api/products?${params}`, { cache: "no-store" });
    if (!response.ok) return firstStaticProducts(perPage);
    const json = await response.json();
    return Array.isArray(json) && json.length > 0 ? json : firstStaticProducts(perPage);
  } catch {
    return filterStaticCatalog(query);
  }
};
