# Cloudinary Media Integration Guide — ANGKON

## 1. Overview
ANGKON uses **Cloudinary** for image and media asset management, including:
* Luxury product catalog photography (high-resolution zoom views).
* Category banners and marketing graphics.
* Automatic WebP/AVIF format optimization and responsive srcset delivery.

---

## 2. Environment Configuration

```bash
CLOUDINARY_CLOUD_NAME=<your-cloud-name>
CLOUDINARY_API_KEY=<your-api-key>
CLOUDINARY_API_SECRET=<your-api-secret>
```

---

## 3. Upload & Image Optimization Policies

1. **Upload Pipeline (`src/app/api/admin/upload/route.ts`):**
   * Authenticated admins only (`requireAdminSessionCore`).
   * Supported formats: JPEG, PNG, WebP.
   * Maximum file size: 10MB per image.
   * Auto-tagging by category and product slug.

2. **Delivery Transformations:**
   * Dynamic quality optimization: `q_auto:best`.
   * Responsive width generation: `w_auto,c_limit`.
   * Security watermarks and brand preservation for proprietary apparel designs.

---

## 4. Image Deletion & Category Deletion Rules

1. **An image is deleted only when nothing uses it.** Every cleanup (product edit, product delete, bulk delete, category image change, category delete) checks **products and categories** through `isImageStillReferenced` / `isFolderStillReferenced` in `src/server/catalog/image-references.ts`. A category banner picked from a product photo is therefore never broken by a product edit.
2. **Images are deleted only after the database write succeeds**, so a failed save never leaves a product pointing at a deleted image.
   * Removing one image from a product and pressing Update, replacing a category image, and discarding an upload are admin-confirmed actions: they call `deleteFromCloudinary(src, { forceConfirmed: true })`, so the asset is really removed in development as well as production (only the test environment stays mocked). Other cleanup calls stay simulated outside production.
3. **Deleting a category never deletes products or product images** (`deleteCategorySafely`, `src/server/categories/category-deletion.ts`):
   * Products keep every other category they have.
   * Products left with no category go to the protected **Uncategorized** category (default) or to a category the admin picks (`mode=reassign`).
   * Sub-categories are deleted only when the admin ticks the confirmation (`cascade=true`).
   * Only the deleted category's own banner is removed, and only if no product or other category uses it.
   * Every deletion writes an `AdminAuditLog` entry (`category.delete`).
4. **Uncategorized** (`systemKey: "UNCATEGORIZED"`, slug `uncategorized`) is created the first time a deletion needs it. It is hidden from shoppers (menus, category pages, sitemap) and cannot be renamed, moved, deactivated or deleted in the admin.
