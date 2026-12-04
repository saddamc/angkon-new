import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { reorderCategories } from "@/server/categories/services/category-admin.service";

export const dynamic = "force-dynamic";

// POST /api/admin/categories/reorder — save the order (and parents) of many categories at once.
// Logic: src/server/categories/services/category-admin.service.ts
const adminPost = withAdminRoute(
  async (request) => {
    const result = await reorderCategories(await request.json());
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("Bulk reorder categories error:", "Failed to reorder categories") }
);

export async function POST(request: NextRequest) {
  return adminPost(request);
}
