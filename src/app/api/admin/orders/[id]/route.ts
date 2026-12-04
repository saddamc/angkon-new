import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { getAdminOrderView, updateAdminOrder } from "@/server/orders/services/admin-order-update.service";
import { readAdminOrderBody, updateAdminOrderBodySchema } from "@/server/orders/schemas/admin-order-bodies.schema";

type RouteCtx = { params: Promise<{ id: string }> };

// GET /api/admin/orders/[id]
const adminGet = withAdminRoute(
  async (_request, auth) => {
    const result = await getAdminOrderView(String(auth.params?.id || ""));
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("GET /api/admin/orders/[id] error:", "Failed to load order") }
);

// PATCH /api/admin/orders/[id] — update order status/notes with strict workflow transitions & audit log.
// Logic: src/server/orders/services/admin-order-update.service.ts
const adminPatch = withAdminRoute(
  async (request, auth) => {
    const body = await readAdminOrderBody(request, updateAdminOrderBodySchema);
    const result = await updateAdminOrder(String(auth.params?.id || ""), body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("Failed to update order:", "Failed to update order") }
);

export async function GET(request: NextRequest, context: RouteCtx) {
  return adminGet(request, context);
}

export async function PATCH(request: NextRequest, context: RouteCtx) {
  return adminPatch(request, context);
}
