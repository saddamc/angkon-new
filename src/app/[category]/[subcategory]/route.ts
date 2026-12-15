import type { NextRequest } from "next/server";
import { storefrontNotFoundResponse } from "@/server/http/storefront-not-found";
import {
  categoryPathHref,
  findCategoryPath,
  findCategoryPathBySlugs,
  getCategoryTree,
} from "@/server/categories/catalog-queries";

/**
 * Short category URLs such as "/men/polos" → 308 to "/product-category/men/polos".
 * A Route Handler (not a page) so the answer is a real 308 or 404; see ../route.ts.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ category: string; subcategory: string }> },
) {
  const { category, subcategory } = await params;
  const tree = await getCategoryTree();
  const path = findCategoryPathBySlugs(tree, [category, subcategory]) || findCategoryPath(tree, subcategory);
  if (!path) return storefrontNotFoundResponse();

  return new Response(null, {
    status: 308,
    headers: { Location: `${categoryPathHref(path)}${request.nextUrl.search}` },
  });
}
