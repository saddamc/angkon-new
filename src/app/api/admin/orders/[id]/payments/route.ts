import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { getOrderPaymentHistory } from "@/server/orders/services/order-payment-history.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/orders/[id]/payments
 *
 * Admin payment timeline. Returns provider evidence without ever exposing
 * gateway session URLs, session-key hashes or raw provider payloads.
 */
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
    const result = await getOrderPaymentHistory(id);
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("GET /api/admin/orders/[id]/payments error:", error);
    return NextResponse.json(
      { error: "Payment history is temporarily unavailable." },
      { status: 503 }
    );
  }
}
