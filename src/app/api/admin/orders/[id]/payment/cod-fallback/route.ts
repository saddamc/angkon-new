import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { applyCodFallback } from "@/server/orders/services/order-cod-fallback.service";
import { codFallbackBodySchema, readAdminOrderBody } from "@/server/orders/schemas/admin-order-bodies.schema";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/orders/[id]/payment/cod-fallback
 *
 * Requirements:
 * - Allows switching an unpaid online (SSLCOMMERZ) order to Cash on Delivery ONLY after customer agreement.
 * - Requires an admin reason and confirmation.
 * - Records the payment-method change in audit history and admin notes.
 * - Recalculates COD collectible balance from outstanding balance.
 * - Never converts online orders to COD automatically.
 */
const adminPost = withAdminRoute(
  async (request, auth) => {
    const body = await readAdminOrderBody(request, codFallbackBodySchema);
    const result = await applyCodFallback(String(auth.params?.id || ""), body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  {
    onError: plainErrorResponse(
      "POST /api/admin/orders/[id]/payment/cod-fallback error:",
      "Could not apply COD fallback."
    ),
  }
);

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
