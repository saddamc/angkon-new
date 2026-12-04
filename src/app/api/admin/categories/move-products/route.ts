import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { moveCategoryProducts } from "@/server/categories/services/category-admin.service";

// POST /api/admin/categories/move-products — move every product from one category to another.
// Logic: src/server/categories/services/category-admin.service.ts
const adminPost = withAdminRoute(
  async (request) => {
    const result = await moveCategoryProducts(await request.json());
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("Move products between categories error:", "Failed to move products") }
);

export async function POST(request: NextRequest) {
  return adminPost(request);
}
