import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import {
  getAdminCategories,
  createAdminCategory,
  deleteAdminCategoryHierarchy,
} from "@/server/categories/services/category.service";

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
  async (request) => {
    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("id"));
    const deleteProducts = searchParams.get("delete_products") === "true";
    const rawMode = searchParams.get("mode");
    const mode =
      rawMode === "shift" || rawMode === "delete_products" || rawMode === "unlink"
        ? rawMode
        : deleteProducts
        ? "delete_products"
        : "unlink";
    const targetCategoryId = Number(searchParams.get("target_category_id")) || undefined;
    const deleteCloudinary = searchParams.get("delete_cloudinary") !== "false";

    if (!id) {
      return NextResponse.json({ error: "Missing category id" }, { status: 400 });
    }

    const result = await deleteAdminCategoryHierarchy(id, {
      mode,
      targetCategoryId,
      deleteCloudinary,
    });
    if (!result) {
      return NextResponse.json({ error: "Category not found" }, { status: 404 });
    }

    return NextResponse.json(
      {
        message:
          result.shiftedProductsCount > 0
            ? "Category deleted and products shifted successfully"
            : "Category and associated assets processed successfully",
        deletedCategories: result.deletedCategoriesCount,
        deletedProducts: result.deletedProductsCount,
        shiftedProducts: result.shiftedProductsCount,
        cloudinaryAssetsDeleted: result.cloudinaryAssetsDeleted,
        cloudinaryFoldersCleaned: result.cloudinaryFoldersCleaned,
      },
      { status: 200 }
    );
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
