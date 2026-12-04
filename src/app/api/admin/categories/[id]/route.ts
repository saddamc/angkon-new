import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { updateAdminCategory } from "@/server/categories/services/category-admin.service";

// PATCH / PUT /api/admin/categories/[id] — edit one category (by numeric id or slug).
// Logic: src/server/categories/services/category-admin.service.ts
const adminPatch = withAdminRoute(
  async (request, auth) => {
    const body = await request.json();
    const result = await updateAdminCategory(String(auth.params?.id || ""), body);
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("Update category failed:", "Failed to update category") }
);

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPatch(request, context);
}

export const PUT = PATCH;
