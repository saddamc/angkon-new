import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { clientIp } from "@/server/security/rate-limit";
import { recordCodSettlement } from "@/server/orders/services/order-settlement.service";

/**
 * POST /api/admin/orders/[id]/settlement
 *
 * Stage 5 & Rule 10/11/12: Records courier COD collection & remittance settlement
 * independently from customer payment status and delivery status.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const result = await recordCodSettlement(id, body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("POST /api/admin/orders/[id]/settlement error:", error);
    return NextResponse.json({ error: "Could not update COD settlement." }, { status: 500 });
  }
}
