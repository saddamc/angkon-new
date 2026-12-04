import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { recordManualOrderPayment } from "@/server/orders/services/order-manual-payment.service";
import { manualPaymentBodySchema, readAdminOrderBody } from "@/server/orders/schemas/admin-order-bodies.schema";

/**
 * POST /api/admin/orders/[id]/payments/manual
 *
 * Stage 5 & Rules 5, 6, 11, 12:
 * Allows authorized admins to record verified advance/partial payments (e.g. bKash/Nagad/Cash advance)
 * or issue refund records, automatically recalculating expected COD without altering SSLCOMMERZ logs.
 */
const adminPost = withAdminRoute(
  async (request, auth) => {
    const body = await readAdminOrderBody(request, manualPaymentBodySchema);
    const result = await recordManualOrderPayment(String(auth.params?.id || ""), body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  {
    onError: plainErrorResponse(
      "POST /api/admin/orders/[id]/payments/manual error:",
      "Could not record payment entry."
    ),
  }
);

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
