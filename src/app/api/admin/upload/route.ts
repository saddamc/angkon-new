import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import {
  uploadToCloudinary,
  deleteFromCloudinary,
  deleteCloudinaryFolder,
  buildCloudinaryFolderPath,
  buildCategoryFolderPath,
  extractPublicIdFromUrl,
} from "@/server/integrations/cloudinary";
import { getServerConfig } from "@/server/env/config";

/**
 * POST /api/admin/upload
 * Industry-level Cloudinary upload with hierarchical folder architecture.
 * Product Folder: ANGKON / <CATEGORY> / [SUBCATEGORY] / <PRODUCT_SLUG>
 * Category Folder: ANGKON / CATEGORIES / [PARENT_CATEGORY] / <CATEGORY_NAME_OR_SLUG>
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response;
  }

  if (!getServerConfig().cloudinary.configured) {
    return NextResponse.json(
      { error: "Cloudinary credentials not configured in environment" },
      { status: 503 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("image");

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: "No image provided" }, { status: 400 });
    }

    const category = (formData.get("category") as string) || undefined;
    const subcategory = (formData.get("subcategory") as string) || undefined;
    const product = (formData.get("product") as string) || (formData.get("productSlug") as string) || undefined;
    const sku = (formData.get("sku") as string) || undefined;
    const uploadType = (formData.get("uploadType") as string) || (formData.get("type") as string) || undefined;
    const customFolder = (formData.get("folder") as string) || undefined;

    let finalCat = category;
    let finalSub = subcategory;
    const finalProd = product || (sku ? sku.toLowerCase().replace(/[^a-z0-9]+/g, "-") : undefined);

    // Automatically resolve full category/subcategory hierarchy from database if only one level was passed
    if (uploadType !== "category" && (!finalCat || !finalSub)) {
      try {
        const { connectToDatabase } = await import("@/server/db/mongodb");
        await connectToDatabase();
        const Category = (await import("@/models/Category")).default;

        const targetCat = (finalSub || finalCat || "").trim().toLowerCase().replace(/_/g, "-");
        if (targetCat) {
          const catDoc = await Category.findOne({
            $or: [{ slug: targetCat }, { name: new RegExp(`^${targetCat}$`, "i") }],
          }).lean();

          if (catDoc) {
            const parentId =
              catDoc.parent && Number(catDoc.parent) > 0
                ? Number(catDoc.parent)
                : Array.isArray(catDoc.linked_parents) && catDoc.linked_parents.length > 0
                ? Number(catDoc.linked_parents[0])
                : 0;

            if (parentId > 0) {
              const parentDoc = await Category.findOne({ id: parentId }).lean();
              if (parentDoc) {
                finalCat = parentDoc.slug || parentDoc.name;
                finalSub = catDoc.slug || catDoc.name;
              }
            } else if (!finalCat) {
              finalCat = catDoc.slug || catDoc.name;
            }
          }
        }
      } catch (catLookupErr) {
        console.warn("Failed to lookup category hierarchy for upload folder:", catLookupErr);
      }
    }

    let folder = customFolder;
    if (!folder) {
      if (uploadType === "category") {
        folder = buildCategoryFolderPath({ category: finalCat, subcategory: finalSub });
      } else {
        folder = buildCloudinaryFolderPath({
          category: finalCat,
          subcategory: finalSub,
          product: finalProd,
        });
      }
    }

    const filename = (file as File).name ?? "upload.jpg";
    const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Image exceeds 15 MB maximum size." },
        { status: 413 }
      );
    }

    const isSvg = file.type === "image/svg+xml" || filename.toLowerCase().endsWith(".svg");
    if (isSvg) {
      return NextResponse.json(
        { error: "SVG uploads are disabled for security. Please upload PNG, JPG, WebP, or GIF." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Category and product images are converted to WebP (preserve animated GIF)
    const isGif = file.type === "image/gif" || filename.toLowerCase().endsWith(".gif");
    const shouldConvertToWebP = !isGif;

    let uploadBuffer = buffer;
    if (shouldConvertToWebP) {
      try {
        const sharpInstance = sharp(buffer).rotate();
        const meta = await sharpInstance.metadata();
        const maxSide = 1800;
        let pipeline = sharpInstance;
        if (meta.width && meta.height && (meta.width > maxSide || meta.height > maxSide)) {
          pipeline = pipeline.resize({
            width: meta.width >= meta.height ? maxSide : undefined,
            height: meta.height > meta.width ? maxSide : undefined,
            fit: "inside",
            withoutEnlargement: true,
          });
        }
        uploadBuffer = await pipeline.webp({ quality: 88, effort: 4 }).toBuffer();
      } catch (sharpErr) {
        console.warn("Sharp WebP conversion failed/skipped, using original buffer:", sharpErr);
        uploadBuffer = buffer;
      }
    }

    const result = await uploadToCloudinary(uploadBuffer, {
      folder,
      overwrite: true,
      format: shouldConvertToWebP ? "webp" : undefined,
    });

    // Ensure id is always a numeric timestamp (not Cloudinary's hex asset_id string)
    // so Mongoose and frontend Number schemas never encounter NaN casting errors.
    const numericId = Date.now();

    return NextResponse.json({
      url: result.secure_url,
      public_id: result.public_id,
      id: numericId,
      asset_id: result.asset_id,
      alt: (formData.get("alt") as string) || filename.replace(/\.[^.]+$/, ""),
      width: result.width,
      height: result.height,
      format: result.format || (shouldConvertToWebP ? "webp" : undefined),
      folder,
    });
  } catch (err: unknown) {
    console.error("Cloudinary upload error:", err);
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/upload
 * Permanently destroys image(s) or folder in Cloudinary by public_id, URL, items array, or folder path.
 */
export async function DELETE(request: NextRequest) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response;
  }

  if (!getServerConfig().cloudinary.configured) {
    return NextResponse.json(
      { error: "Cloudinary credentials not configured in environment" },
      { status: 503 }
    );
  }

  const itemsToDelete: string[] = [];
  let folderToDelete: string | undefined;

  // Accept JSON body { public_id, url, id, items, urls, folder }
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      const body = (await request.json()) as {
        public_id?: string;
        url?: string;
        id?: string | number;
        folder?: string;
        items?: Array<{ id?: string | number; url?: string; public_id?: string }>;
        urls?: string[];
        public_ids?: string[];
      };

      if (body.folder) folderToDelete = body.folder;
      if (body.public_id) itemsToDelete.push(body.public_id);
      if (body.url) itemsToDelete.push(body.url);
      if (body.id && !body.url && !body.public_id && typeof body.id === "string" && body.id.includes("/")) {
        itemsToDelete.push(body.id);
      }

      if (Array.isArray(body.items)) {
        for (const item of body.items) {
          if (item?.public_id) itemsToDelete.push(item.public_id);
          else if (item?.url) itemsToDelete.push(item.url);
          else if (item?.id && typeof item.id === "string" && item.id.includes("/")) itemsToDelete.push(item.id);
        }
      }
      if (Array.isArray(body.urls)) {
        itemsToDelete.push(...body.urls);
      }
      if (Array.isArray(body.public_ids)) {
        itemsToDelete.push(...body.public_ids);
      }
    } catch {
      // fall through to search params
    }
  }

  // Accept query params ?public_id= or ?url= or ?id= or ?folder=
  if (itemsToDelete.length === 0 && !folderToDelete) {
    const { searchParams } = new URL(request.url);
    const pubId = searchParams.get("public_id");
    const url = searchParams.get("url");
    const id = searchParams.get("id");
    const folder = searchParams.get("folder");

    if (pubId) itemsToDelete.push(pubId);
    if (url) itemsToDelete.push(url);
    if (id && !url && !pubId && id.includes("/")) itemsToDelete.push(id);
    if (folder) folderToDelete = folder;
  }

  if (itemsToDelete.length === 0 && !folderToDelete) {
    return NextResponse.json(
      { error: "Missing public_id, image URL, items, or folder for deletion" },
      { status: 400 }
    );
  }

  try {
    const results: Array<{ id: string; result: string }> = [];

    let ProductModel: typeof import("@/models/Product").Product | null = null;
    let CategoryModel: typeof import("@/models/Category").Category | null = null;
    try {
      const { connectToDatabase } = await import("@/server/db/mongodb");
      await connectToDatabase();
      ProductModel = (await import("@/models/Product")).default;
      CategoryModel = (await import("@/models/Category")).default;
    } catch (dbErr) {
      console.warn("MongoDB connection warning in upload delete:", dbErr);
    }

    // Delete individual assets only if no product or category still references them
    for (const item of itemsToDelete) {
      if (!item) continue;
      const cleanPublicId = extractPublicIdFromUrl(item);
      if (cleanPublicId) {
        try {
          const escapeRegex = (s: string) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
          const refPattern = new RegExp(escapeRegex(cleanPublicId));

          if (ProductModel) {
            const isUsedByProduct = await ProductModel.exists({
              "images.src": refPattern,
            });
            if (isUsedByProduct) {
              console.warn(`Preserving Cloudinary image "${cleanPublicId}" as it is referenced by a product.`);
              results.push({ id: cleanPublicId, result: "preserved_in_use" });
              continue;
            }
          }

          if (CategoryModel) {
            const isUsedByCategory = await CategoryModel.exists({
              $or: [
                { "image.src": refPattern },
                { "meta_data.value": refPattern },
              ],
            });
            if (isUsedByCategory) {
              console.warn(`Preserving Cloudinary image "${cleanPublicId}" as it is referenced by a category.`);
              results.push({ id: cleanPublicId, result: "preserved_in_use" });
              continue;
            }
          }

          // An admin discarded this upload (removed it, cancelled or replaced it) and
          // no product or category uses it: a confirmed action, deleted for real.
          const delResult = await deleteFromCloudinary(cleanPublicId, { forceConfirmed: true });
          results.push({ id: cleanPublicId, result: delResult.result });
        } catch (delErr) {
          console.warn(`Failed to destroy Cloudinary item ${cleanPublicId}:`, delErr);
        }
      }
    }

    // Delete folder if requested
    let folderResult = null;
    if (folderToDelete) {
      // Only folders inside ANGKON/ may be removed, never the roots, and never one that a product or
      // category image still points to. (Matching is case-insensitive: Cloudinary folders are not.)
      const folderSegments = folderToDelete
        .trim()
        .replace(/^\/+|\/+$/g, "")
        .split("/")
        .filter(Boolean);
      const normalizedFolder = folderSegments.join("/");
      const protectedRoots = ["ANGKON", "ANGKON/PRODUCTS", "ANGKON/CATEGORIES"];
      if (
        folderSegments.length < 2 ||
        folderSegments[0].toUpperCase() !== "ANGKON" ||
        folderSegments.some((segment) => segment === "." || segment === "..") ||
        protectedRoots.includes(normalizedFolder.toUpperCase())
      ) {
        return NextResponse.json(
          { error: "Refusing to delete this folder: only sub-folders of ANGKON/ can be removed." },
          { status: 400 }
        );
      }

      const folderPattern = new RegExp(
        `${normalizedFolder.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}/`,
        "i"
      );
      const folderInUse =
        (ProductModel ? await ProductModel.exists({ "images.src": folderPattern }) : null) ||
        (CategoryModel
          ? await CategoryModel.exists({
              $or: [{ "image.src": folderPattern }, { "meta_data.value": folderPattern }],
            })
          : null);

      if (folderInUse) {
        folderResult = { preserved: "folder_in_use" };
      } else {
        folderResult = await deleteCloudinaryFolder(normalizedFolder).catch((err) => {
          console.warn(`Failed to destroy Cloudinary folder ${normalizedFolder}:`, err);
          return null;
        });
      }
    }

    return NextResponse.json({
      success: true,
      deletedCount: results.length,
      results,
      folderResult,
    });
  } catch (err: unknown) {
    console.error("Cloudinary delete error:", err);
    const message = err instanceof Error ? err.message : "Delete failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
