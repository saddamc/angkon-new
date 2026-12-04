import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { getAdminOrderDetails } from "@/server/orders/services/order-details.service";

export const dynamic = "force-dynamic";

/** GET — full Stage 2 Order Details (customer, items, breakdown, payments, shipments, real DB timeline). */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const result = await getAdminOrderDetails(id);
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("GET /api/admin/orders/[id]/details error:", error);
    return NextResponse.json({ error: "Failed to load order details." }, { status: 500 });
  }
}
