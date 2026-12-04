import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { getAdminOrderDetails } from "@/server/orders/services/order-details.service";

export const dynamic = "force-dynamic";

/** GET — full Stage 2 Order Details (customer, items, breakdown, payments, shipments, real DB timeline). */
const adminGet = withAdminRoute(
  async (_request, auth) => {
    const result = await getAdminOrderDetails(String(auth.params?.id || ""));
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  {
    onError: plainErrorResponse(
      "GET /api/admin/orders/[id]/details error:",
      "Failed to load order details."
    ),
  }
);

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminGet(request, context);
}
