import { NextRequest, NextResponse } from "next/server";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { clientIp } from "@/server/security/rate-limit";
import { applyCodFallback } from "@/server/orders/services/order-cod-fallback.service";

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
    const result = await applyCodFallback(id, body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("POST /api/admin/orders/[id]/payment/cod-fallback error:", error);
    return NextResponse.json(
      { error: "Could not apply COD fallback." },
      { status: 500 }
    );
  }
}
