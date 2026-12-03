import { NextResponse } from "next/server";
import { z } from "zod";
import {
  listAdminProducts,
  createAdminProduct,
  bulkDeleteAdminProducts,
} from "@/server/products/services/product.service";
import { withAdminRoute, parseJsonBody, parseSearchParams } from "@/server/http";

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  per_page: z.coerce.number().int().min(1).max(500).optional().default(20),
  search: z.string().optional().default(""),
});

const createProductSchema = z
  .object({
    name: z.string().trim().min(1, "Product name is required."),
  })
  .passthrough();

const bulkDeleteSchema = z.object({
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "No product IDs provided"),
});

// GET /api/admin/products — list all products from MongoDB Atlas
export const GET = withAdminRoute(async (request) => {
  const { page, per_page: perPage, search } = parseSearchParams(request, listQuerySchema);
  const result = await listAdminProducts({ page, perPage, search });
  return NextResponse.json(result, {
    status: 200,
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
});

// POST /api/admin/products — create product in MongoDB Atlas
export const POST = withAdminRoute(async (request) => {
  const body = await parseJsonBody(request, createProductSchema);
  const result = await createAdminProduct(body);

  return NextResponse.json(result.payload, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
});

// DELETE /api/admin/products — bulk delete products
export const DELETE = withAdminRoute(async (request) => {
  const { ids } = await parseJsonBody(request, bulkDeleteSchema);
  const result = await bulkDeleteAdminProducts(ids);

  return NextResponse.json({
    ok: true,
    deletedCount: result.deletedCount,
    deletedIds: result.deletedIds,
  });
});
