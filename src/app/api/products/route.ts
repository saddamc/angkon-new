import { NextResponse } from "next/server";
import { z } from "zod";
import { getDbProducts, type DbProductQuery } from "@/server/products/catalog-cache";
import { withPublicRoute, parseSearchParams } from "@/server/http";

const productsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  perPage: z.coerce.number().int().min(1).max(200).optional().default(12),
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
  onSale: z.string().optional(),
  orderby: z.string().optional(),
  order: z.string().optional(),
});

export const GET = withPublicRoute(
  async (request) => {
    const query = parseSearchParams(request, productsQuerySchema);
    const products = await getDbProducts({
      page: query.page,
      perPage: query.perPage,
      search: query.search || undefined,
      category: query.category || undefined,
      onSale: query.onSale === "true",
      orderby: (query.orderby as DbProductQuery["orderby"]) || undefined,
      order: (query.order as DbProductQuery["order"]) || undefined,
    });

    return NextResponse.json(products, {
      headers: {
        "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=300",
      },
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Failed to fetch products" }
);
