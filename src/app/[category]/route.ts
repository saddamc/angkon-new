import type { NextRequest } from "next/server";
import { storefrontNotFoundResponse } from "@/server/http/storefront-not-found";
import { categoryPathHref, findCategoryPath, getCategoryTree } from "@/server/categories/catalog-queries";

/**
 * Short category URLs such as "/polos" → 308 to "/product-category/men/polos".
 *
 * This is a Route Handler, not a page, on purpose: a page under the root
 * loading.tsx starts streaming with status 200 before redirect()/notFound()
 * run, so the redirect became a 1-second <meta refresh> and unknown paths
 * (e.g. "/adminer.php") answered 200. A Route Handler sends a real 308 or 404.
 */
const RESERVED_SLUGS = new Set([
  "products",
  "cart",
  "checkout",
  "search",
  "admin",
  "api",
  "category",
  "about",
  "contact",
  "shipping",
  "returns",
  "terms",
  "privacy",
  "sale",
  "policies",
]);

export async function GET(request: NextRequest, { params }: { params: Promise<{ category: string }> }) {
  const { category: slug } = await params;
  if (RESERVED_SLUGS.has(slug.toLowerCase())) return storefrontNotFoundResponse();

  const path = findCategoryPath(await getCategoryTree(), slug);
  if (!path) return storefrontNotFoundResponse();

  // Relative Location keeps the public host when running behind a reverse proxy.
  return new Response(null, {
    status: 308,
    headers: { Location: `${categoryPathHref(path)}${request.nextUrl.search}` },
  });
}
