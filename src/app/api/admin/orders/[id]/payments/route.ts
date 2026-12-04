import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { getOrderPaymentHistory } from "@/server/orders/services/order-payment-history.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/orders/[id]/payments
 *
 * Admin payment timeline. Returns provider evidence without ever exposing
 * gateway session URLs, session-key hashes or raw provider payloads.
 */
const adminGet = withAdminRoute(
  async (_request, auth) => {
    const result = await getOrderPaymentHistory(String(auth.params?.id || ""));
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  {
    onError: plainErrorResponse(
      "GET /api/admin/orders/[id]/payments error:",
      "Payment history is temporarily unavailable.",
      { status: 503 }
    ),
  }
);

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminGet(request, context);
}
