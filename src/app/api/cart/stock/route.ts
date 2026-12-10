import { NextResponse } from "next/server";
import { z } from "zod";
import { withPublicRoute, parseJsonBody } from "@/server/http";
import { Product } from "@/models/Product";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive().optional(),
        slug: z.string().trim().max(200).optional(),
      })
    )
    .max(50),
});

/**
 * POST /api/cart/stock { items: [{ productId, slug? }] }
 * Read-only. Returns live stock for the products in a shopper's cart so the
 * cart can drop sold-out items and lower quantities before checkout. Uses the
 * same rules as order creation: a product is unavailable when it is marked out
 * of stock, and tracked stock caps the total across all of its size/color lines.
 * Products that no longer exist are simply left out of the answer.
 */
export const POST = withPublicRoute(
  async (request) => {
    const limit = await rateLimit(`cart-stock:ip:${hashIp(clientIp(request))}`, 60, 60);
    if (!limit.allowed) {
      return createRateLimitResponse(limit, "Too many requests. Please wait a moment.");
    }

    const { items } = await parseJsonBody(request, bodySchema);

    const ids = [...new Set(items.map((i) => i.productId).filter((id): id is number => Boolean(id)))];
    const slugs = [...new Set(items.map((i) => i.slug?.toLowerCase()).filter((s): s is string => Boolean(s)))];
    if (ids.length === 0 && slugs.length === 0) {
      return NextResponse.json({ items: [] }, { headers: { "Cache-Control": "no-store" } });
    }

    // Read the database directly: the catalog cache is not refreshed when stock is
    // reserved by an order, so it can be minutes behind.
    const products = await Product.find({
      $or: [{ id: { $in: ids } }, ...(slugs.length ? [{ slug: { $in: slugs } }] : [])],
    })
      .select("id name slug stock_status stock_quantity")
      .lean<Array<{ id: number; name: string; slug: string; stock_status?: string; stock_quantity?: number | null }>>();

    const result: Array<{ productId: number; name: string; inStock: boolean; available: number | null }> = [];
    for (const product of products) {
      const tracked = product.stock_quantity;
      const available = typeof tracked === "number" && tracked >= 0 ? Math.floor(tracked) : null;
      const inStock = product.stock_status !== "outofstock" && (available === null || available > 0);
      result.push({ productId: product.id, name: product.name, inStock, available });
    }

    return NextResponse.json({ items: result }, { headers: { "Cache-Control": "no-store" } });
  },
  { defaultErrorMessage: "Could not check stock." }
);
