import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import {
  getAdminCategories,
  createAdminCategory,
  syncRealCategoriesFile,
} from "@/server/categories/services/category.service";
import { deleteCategorySafely } from "@/server/categories/category-deletion";

export const dynamic = "force-dynamic";

// GET / POST / DELETE /api/admin/categories
// Logic: src/server/categories/services/category.service.ts
// (createAdminCategory derives the slug with slugifyCategory(name) and makes it unique).

/** Errors here answer with the error's own message, as these routes always did. */
function errorWithMessage(logLabel: string, fallback: string) {
  return (err: unknown) => {
    console.error(logLabel, err);
    const message = err instanceof Error ? err.message : "";
    return NextResponse.json({ error: message || fallback }, { status: 500 });
  };
}

const adminGet = withAdminRoute(
  async () => {
    const categories = await getAdminCategories();
    return NextResponse.json(categories, {
      status: 200,
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
    });
  },
  { onError: plainErrorResponse("Admin categories GET error:", "Failed to fetch categories") }
);

const adminPost = withAdminRoute(
  async (request) => {
    const body = await request.json();
    if (!body || !body.name || !String(body.name).trim()) {
      return NextResponse.json({ error: "Category name is required." }, { status: 400 });
    }

    const categoryDoc = await createAdminCategory(body);

    return NextResponse.json(categoryDoc, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  },
  { onError: errorWithMessage("Admin categories POST error:", "Failed to create category") }
);

const adminDelete = withAdminRoute(
  async (request, auth) => {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing category id" }, { status: 400 });
    }

    // Deleting a category never deletes products or their images. Products that
    // lose their last real category go to the protected Uncategorized category
    // (default) or to a category the admin picks. "delete_products" is ignored.
    const mode = searchParams.get("mode") === "reassign" ? "reassign" : "uncategorized";
    const destinationId =
      Number(searchParams.get("destination") ?? searchParams.get("destinationId") ?? 0) || null;
    const cascade = searchParams.get("cascade") === "true";
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      undefined;

    const result = await deleteCategorySafely({
      id,
      mode,
      destinationId,
      cascade,
      actor: String(auth.user ?? "admin"),
      ip,
      userAgent: request.headers.get("user-agent") || "",
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, analysis: result.analysis ?? null },
        { status: result.status }
      );
    }

    // Keep the local JSON mirror in sync (development convenience; no-op on read-only hosts).
    try {
      syncRealCategoriesFile((cats) =>
        cats.filter((c) => !result.stats.deletedCategoryIds.includes(Number(c.id)))
      );
    } catch (syncError) {
      console.warn("Failed to sync deleted category to real-categories.json:", syncError);
    }

    return NextResponse.json({ message: "Category deleted", ...result.stats }, { status: 200 });
  },
  { onError: errorWithMessage("Admin categories DELETE error:", "Failed to delete category") }
);

export async function GET(request: NextRequest) {
  return adminGet(request);
}

export async function POST(request: NextRequest) {
  return adminPost(request);
}

export async function DELETE(request: NextRequest) {
  return adminDelete(request);
}
