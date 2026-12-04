import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { recordCodSettlement } from "@/server/orders/services/order-settlement.service";
import { codSettlementBodySchema, readAdminOrderBody } from "@/server/orders/schemas/admin-order-bodies.schema";

/**
 * POST /api/admin/orders/[id]/settlement
 *
 * Stage 5 & Rule 10/11/12: Records courier COD collection & remittance settlement
 * independently from customer payment status and delivery status.
 */
const adminPost = withAdminRoute(
  async (request, auth) => {
    const body = await readAdminOrderBody(request, codSettlementBodySchema);
    const result = await recordCodSettlement(String(auth.params?.id || ""), body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  {
    onError: plainErrorResponse(
      "POST /api/admin/orders/[id]/settlement error:",
      "Could not update COD settlement."
    ),
  }
);

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
