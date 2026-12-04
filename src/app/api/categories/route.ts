import { NextResponse } from "next/server";
import { getDbCategories } from "@/server/categories/catalog-cache";
import { withPublicRoute } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = withPublicRoute(
  async () => {
    const categories = await getDbCategories();
    return NextResponse.json(categories, {
      headers: {
        "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=300",
      },
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Failed to fetch categories" }
);
