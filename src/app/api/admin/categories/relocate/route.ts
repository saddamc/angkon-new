import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { relocateCategory } from "@/server/categories/services/category-admin.service";

// POST /api/admin/categories/relocate — move one category under a new parent.
// Logic: src/server/categories/services/category-admin.service.ts
const adminPost = withAdminRoute(
  async (request) => {
    const result = await relocateCategory(await request.json());
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("Category relocate error:", "Failed to relocate category") }
);

export async function POST(request: NextRequest) {
  return adminPost(request);
}
