import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { clientIp } from "@/server/security/rate-limit";
import { recordManualOrderPayment } from "@/server/orders/services/order-manual-payment.service";

/**
 * POST /api/admin/orders/[id]/payments/manual
 *
 * Stage 5 & Rules 5, 6, 11, 12:
 * Allows authorized admins to record verified advance/partial payments (e.g. bKash/Nagad/Cash advance)
 * or issue refund records, automatically recalculating expected COD without altering SSLCOMMERZ logs.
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
    const result = await recordManualOrderPayment(id, body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("POST /api/admin/orders/[id]/payments/manual error:", error);
    return NextResponse.json({ error: "Could not record payment entry." }, { status: 500 });
  }
}
