import { NextRequest, NextResponse } from "next/server";
import { getDbProductBySlug } from "@/server/products/catalog-cache";
import { withPublicRoute, Errors } from "@/server/http";

const publicGet = withPublicRoute(
  async (_request, context) => {
    const slug = String(context.params?.slug || "").trim();
    if (!slug) {
      throw Errors.badRequest("Missing product slug");
    }

    const product = await getDbProductBySlug(slug);
    if (!product) {
      throw Errors.notFound("Product not found");
    }

    return NextResponse.json(product, {
      headers: {
        "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30",
      },
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Failed to fetch product" }
);

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return publicGet(request, context);
}
