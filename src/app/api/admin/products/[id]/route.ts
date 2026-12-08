import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { connectToDatabase } from "@/server/db/mongodb";
import { Product } from "@/models/Product";
import {
  deleteFromCloudinary,
  deleteCloudinaryFolderIfEmpty,
  extractProductFolderFromUrl,
  extractPublicIdFromUrl,
  getCloudinaryAssetFolder,
  deleteProductCloudinaryFolder,
  buildCloudinaryFolderPath,
} from "@/server/integrations/cloudinary";
import { isCloudinaryUrl } from "@/lib/cloudinary/cloudinary-delivery";
import { getPublicCloudinaryDeliveryDomain } from "@/lib/public-env";
import { publishCatalogChange } from "@/server/catalog/catalog-sync";
import { isFolderStillReferenced, isImageStillReferenced } from "@/server/catalog/image-references";

import REAL_PRODUCTS from "@/data/real-products.json";
import REAL_CATEGORIES from "@/data/real-categories.json";
import {
  resolveProductCategories,
  syncSingleProductAssetFolders,
} from "@/server/categories/category-sync";
import { cleanColorName } from "@/lib/storefront/color-swatches";
import { ZodError } from "zod";
import { productUpdateFields } from "@/server/products/schemas/admin-product.schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const localCategory = (id: number) => (REAL_CATEGORIES as any[]).find((rc) => rc.id === id);

// GET /api/admin/products/[id] — single product by numeric ID or slug from MongoDB (with fallback)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const { id } = await params;
    const decoded = decodeURIComponent(id);
    const numericId = parseInt(decoded, 10);
    await connectToDatabase();

    const query = !isNaN(numericId) && /^\d+$/.test(decoded) ? { id: numericId } : { slug: decoded };
    let product = await Product.findOne(query).lean();

    // Fallback to local catalog if not yet stored in MongoDB
    if (!product) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const local = (REAL_PRODUCTS as any[]).find(
        (p) => (!isNaN(numericId) && p.id === numericId) || p.slug === decoded
      );
      if (local) {
        product = local;
      }
    }

    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    return NextResponse.json(product, {
      status: 200,
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
    });
  } catch (error) {
    console.error("GET product failed:", error);
    // Even if database has a connection issue, serve from local catalog fallback
    try {
      const { id } = await params;
      const decoded = decodeURIComponent(id);
      const numericId = parseInt(decoded, 10);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const local = (REAL_PRODUCTS as any[]).find(
        (p) => (!isNaN(numericId) && p.id === numericId) || p.slug === decoded
      );
      if (local) {
        return NextResponse.json(local, { status: 200 });
      }
    } catch {
      /* ignore */
    }
    return NextResponse.json({ error: "Failed to fetch product" }, { status: 500 });
  }
}

// PUT /api/admin/products/[id] — update product in MongoDB Atlas
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const { id } = await params;
    const decoded = decodeURIComponent(id);
    const numericId = parseInt(decoded, 10);
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body", code: "INVALID_JSON" }, { status: 400 });
    }
    // Typed, bounded fields only; identity keys dropped; operator keys refused.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body: Record<string, any> = productUpdateFields(raw);
    await connectToDatabase();

    const query = !isNaN(numericId) && /^\d+$/.test(decoded) ? { id: numericId } : { slug: decoded };

    // Fetched once here: needed for the slug-conflict check below and for the
    // image/category diffing further down.
    const existing = await Product.findOne(query).lean();

    // `slug` has a unique index. Reject a collision with an actionable message
    // instead of letting Mongo's E11000 surface as a generic 500.
    if (typeof body.slug === "string" && body.slug.trim()) {
      const wantedSlug = body.slug.trim();
      body.slug = wantedSlug;

      const clash = await Product.findOne({
        slug: wantedSlug,
        ...(existing?._id ? { _id: { $ne: existing._id } } : {}),
      })
        .select("id name slug")
        .lean();

      if (clash) {
        return NextResponse.json(
          {
            error: `The URL slug "${wantedSlug}" is already used by product #${clash.id} (${clash.name}). Choose a different slug, for example "${wantedSlug}-2".`,
            code: "SLUG_TAKEN",
            conflict: { id: clash.id, name: clash.name, slug: clash.slug },
          },
          { status: 409 }
        );
      }
    }

    const regularPrice = body.regular_price ? String(body.regular_price) : "";
    const salePrice = body.sale_price ? String(body.sale_price) : "";
    body.regular_price = regularPrice;
    body.sale_price = salePrice;
    const hasSalePrice = Boolean(
      salePrice && parseFloat(salePrice) > 0 && parseFloat(salePrice) < parseFloat(regularPrice || "99999999")
    );
    body.on_sale = Boolean(body.on_sale !== undefined ? body.on_sale : hasSalePrice);
    body.updatedAt = new Date();

    if (body.buy_price !== undefined) {
      body.buy_price = String(body.buy_price);
    }

    // Keep sizes array and attributes[Size] completely synchronized
    if (Array.isArray(body.sizes)) {
      body.sizes = body.sizes.map(String).map((s: string) => s.trim()).filter(Boolean);
      if (Array.isArray(body.attributes)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sizeAttrIdx = body.attributes.findIndex((a: any) => {
          const n = String(a?.name || "").toLowerCase();
          return n === "size" || n === "sizes";
        });
        if (sizeAttrIdx >= 0) {
          body.attributes[sizeAttrIdx].options = body.sizes;
        } else if (body.sizes.length > 0) {
          body.attributes.push({
            id: 0,
            name: "Size",
            visible: true,
            variation: false,
            options: body.sizes,
          });
        }
      }
    } else if (Array.isArray(body.attributes)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sizeAttr = body.attributes.find((a: any) => {
        const n = String(a?.name || "").toLowerCase();
        return n === "size" || n === "sizes";
      });
      if (sizeAttr && Array.isArray(sizeAttr.options)) {
        body.sizes = sizeAttr.options.map(String).map((s: string) => s.trim()).filter(Boolean);
      }
    }

    // Keep colors array and attributes[Color] completely synchronized with clean Color Names
    if (Array.isArray(body.colors)) {
      body.colors = body.colors
        .map(String)
        .map((s: string) => cleanColorName(s.trim()))
        .filter(Boolean);
      if (Array.isArray(body.attributes)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const colorAttrIdx = body.attributes.findIndex((a: any) => {
          const n = String(a?.name || "").toLowerCase();
          return n === "color" || n === "colors" || n === "colour" || n === "colours";
        });
        if (colorAttrIdx >= 0) {
          body.attributes[colorAttrIdx].options = body.colors;
        } else if (body.colors.length > 0) {
          body.attributes.push({
            id: 0,
            name: "Color",
            visible: true,
            variation: false,
            options: body.colors,
          });
        }
      }
    } else if (Array.isArray(body.attributes)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const colorAttr = body.attributes.find((a: any) => {
        const n = String(a?.name || "").toLowerCase();
        return n === "color" || n === "colors" || n === "colour" || n === "colours";
      });
      if (colorAttr && Array.isArray(colorAttr.options)) {
        body.colors = colorAttr.options
          .map(String)
          .map((s: string) => cleanColorName(s.trim()))
          .filter(Boolean);
      }
    }

    if (body.stock_quantity !== undefined) {
      if (body.stock_quantity === null || body.stock_quantity === "" || isNaN(Number(body.stock_quantity))) {
        body.stock_quantity = null;
      } else {
        body.stock_quantity = Number(body.stock_quantity);
        if (body.manage_stock === undefined) {
          body.manage_stock = true;
        }
      }
    }
    if (body.manage_stock !== undefined) {
      body.manage_stock = Boolean(body.manage_stock);
    }
    if (body.manage_stock && body.stock_quantity === 0 && (!body.stock_status || body.stock_status === "instock")) {
      body.stock_status = "outofstock";
    }

    // Categories are re-read from the categories collection so name / slug / parent are always
    // correct and de-duplicated (an empty list clears the product's categories).
    if (Array.isArray(body.categories)) {
      body.categories = await resolveProductCategories(body.categories, localCategory);
    }

    // 1. Existing product already fetched above (used for the slug check).
    //    Detect category changes & removed images from it here.
    //    Product image URLs remain stable when product categories change.

    // 3. Work out which assets are no longer attached to this product.
    //    Deletion is DEFERRED until after the database write succeeds — otherwise
    //    a failed update (duplicate slug, validation error, crash) would destroy
    //    images that the database still points at, leaving 404 thumbnails.
    const removedImageSources: string[] = [];
    if (existing && Array.isArray(existing.images) && Array.isArray(body.images)) {
      const newImages = body.images;
      // Extract file basenames from new images so relocated images are recognized and preserved
      const newBasenames = new Set(
        newImages.map((img: string | { src?: string } | null | undefined) => {
          const src = typeof img === "string" ? img : img?.src;
          if (!src) return "";
          const pub = extractPublicIdFromUrl(src);
          return pub ? pub.split("/").pop() : "";
        }).filter(Boolean)
      );

      for (const oldImg of existing.images) {
        const oldSrc = typeof oldImg === "string" ? oldImg : oldImg?.src;
        if (oldSrc && typeof oldSrc === "string" && isCloudinaryUrl(oldSrc, getPublicCloudinaryDeliveryDomain())) {
          const oldPub = extractPublicIdFromUrl(oldSrc);
          const oldBasename = oldPub ? oldPub.split("/").pop() : "";

          // Only consider deleting if the asset was truly removed from the
          // product (not merely relocated to another folder).
          if (oldBasename && !newBasenames.has(oldBasename)) {
            removedImageSources.push(oldSrc);
          }
        }
      }
    }

    let updated = await Product.findOneAndUpdate(
      query,
      { $set: body },
      { returnDocument: "after" }
    );

    // If product wasn't in MongoDB yet (it was in static REAL_PRODUCTS), create it now!
    if (!updated) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const local = (REAL_PRODUCTS as any[]).find(
        (p) => (!isNaN(numericId) && p.id === numericId) || p.slug === decoded
      );
      if (local) {
        updated = await Product.create({
          ...local,
          ...body,
          id: local.id,
          slug: body.slug || local.slug,
        });
      }
    }

    if (!updated) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    // 4. The row is safely saved — only now remove assets that no product and
    //    no category references any more.
    for (const oldSrc of removedImageSources) {
      try {
        const isUsedElsewhere = await isImageStillReferenced(oldSrc);
        if (!isUsedElsewhere) {
          // The admin removed this image and pressed Update: an explicit, confirmed
          // action, so it is deleted for real in every environment (tests stay mocked).
          const res = await deleteFromCloudinary(oldSrc, { forceConfirmed: true });
          if (res?.result === "ok" || res?.result === "not found") {
            console.log(`Deleted removed product image from Cloudinary: ${oldSrc}`);
          } else {
            console.warn(`Cloudinary did not delete removed image "${oldSrc}": ${res?.result ?? "no result"}`);
          }
        } else {
          console.warn(`Preserving removed image "${oldSrc}" as another product or category references it.`);
        }
      } catch (delErr) {
        console.warn(`Error deleting removed image "${oldSrc}":`, delErr);
      }
    }

    if (body.categories !== undefined || body.slug !== undefined) {
      await syncSingleProductAssetFolders({
        id: updated.id,
        slug: updated.slug,
        categories: updated.categories,
        images: updated.images,
      });
    }

    await publishCatalogChange();
    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Invalid product data.", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }
    console.error("Update product failed:", error);

    // Unique-index race: two requests claimed the same slug at once.
    if (
      typeof error === "object" &&
      error !== null &&
      (error as { code?: number }).code === 11000
    ) {
      return NextResponse.json(
        {
          error:
            "That URL slug is already used by another product. Choose a different slug.",
          code: "SLUG_TAKEN",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ error: "Failed to update product" }, { status: 500 });
  }
}

// DELETE /api/admin/products/[id] — delete product from MongoDB Atlas
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const { id } = await params;
    const numericId = parseInt(id, 10);
    await connectToDatabase();

    const query = isNaN(numericId) ? { slug: id } : { id: numericId };
    const product = await Product.findOneAndDelete(query);

    if (!product) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    await publishCatalogChange();

    // 1. Gather all candidate product folders and image sources
    const productIdentifiers = [
      product.slug,
      product.sku,
      product.name,
      id,
    ].filter(Boolean) as string[];

    const candidateFolders = new Set<string>();
    const imageSrcs: string[] = [];

    if (Array.isArray(product.images)) {
      for (const img of product.images) {
        const src = typeof img === "string" ? img : img?.src;
        if (src && typeof src === "string" && isCloudinaryUrl(src, getPublicCloudinaryDeliveryDomain())) {
          imageSrcs.push(src);
          const folder = extractProductFolderFromUrl(src, productIdentifiers);
          if (folder) {
            candidateFolders.add(folder);
          }
        }
      }
    }

    // Also check standard product folder structure: ANGKON/PRODUCTS/[CAT]/[SUB]/[SLUG]
    if (product.slug) {
      let catSlug = "";
      let subSlug = "";
      if (Array.isArray(product.categories) && product.categories.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const subCat = product.categories.find((c: any) => c.parent && Number(c.parent) > 0);
        if (subCat) {
          subSlug = subCat.slug || subCat.name || "";
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const parentCat = product.categories.find((c: any) => c.id === subCat.parent);
          if (parentCat) catSlug = parentCat.slug || parentCat.name || "";
        } else {
          catSlug = product.categories[0].slug || product.categories[0].name || "";
        }
      }

      const expectedFolder = buildCloudinaryFolderPath({
        category: catSlug || undefined,
        subcategory: subSlug || undefined,
        product: product.slug,
      });

      if (expectedFolder && expectedFolder.split("/").length >= 3) {
        candidateFolders.add(expectedFolder);
      }
    }

    const deletedFolders = new Set<string>();

    // 2. Delete product-level Cloudinary folders ONLY IF no other product references them (e.g. duplicated products)
    const liveAssetFolders = new Set<string>();
    for (const src of imageSrcs) {
      const liveFolder = await getCloudinaryAssetFolder(src);
      if (liveFolder) liveAssetFolders.add(liveFolder);
    }

    for (const folder of candidateFolders) {
      try {
        const isFolderUsedElsewhere = await isFolderStillReferenced(folder, {
          exceptProductObjectIds: [product._id],
        });

        if (!isFolderUsedElsewhere) {
          await deleteProductCloudinaryFolder(folder, { forceConfirmed: true });
          deletedFolders.add(folder);
        } else {
          console.warn(`Preserving Cloudinary folder "${folder}" as another product or category references it.`);
        }
      } catch (fErr) {
        console.warn(`Error cleaning up Cloudinary folder "${folder}":`, fErr);
      }
    }

    // 3. For any images not inside a deleted folder, clean up individually if unreferenced
    for (const src of imageSrcs) {
      const wasFolderDeleted = Array.from(deletedFolders).some((f) => src.includes(f));
      if (!wasFolderDeleted) {
        try {
          const isUsedElsewhere = await isImageStillReferenced(src, {
            exceptProductObjectIds: [product._id],
          });
          if (!isUsedElsewhere) {
            await deleteFromCloudinary(src, { forceConfirmed: true });
          }
        } catch (e) {
          console.warn("Cloudinary cleanup error on product deletion:", e);
        }
      }
    }

    // 4. Clean up empty Dynamic Folder (`asset_folder`) left behind if product had been moved
    for (const folder of liveAssetFolders) {
      try {
        await deleteCloudinaryFolderIfEmpty(folder, { walkUp: false, minDepth: 3 });
      } catch {
        // ignore non-empty or already removed
      }
    }

    return NextResponse.json({ message: "Product and associated assets deleted successfully" }, { status: 200 });
  } catch (error) {
    console.error("Delete product failed:", error);
    return NextResponse.json({ error: "Failed to delete product" }, { status: 500 });
  }
}
