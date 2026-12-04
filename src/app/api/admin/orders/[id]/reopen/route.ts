import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, plainErrorResponse } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { reopenCancelledOrder } from "@/server/orders/services/order-reopen.service";
import { readAdminOrderBody, reopenOrderBodySchema } from "@/server/orders/schemas/admin-order-bodies.schema";

export const dynamic = "force-dynamic";

const adminPost = withAdminRoute(
  async (request, auth) => {
    const body = await readAdminOrderBody(request, reopenOrderBodySchema);
    const result = await reopenCancelledOrder(String(auth.params?.id || ""), body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  },
  { onError: plainErrorResponse("POST /api/admin/orders/[id]/reopen error:", "Failed to reopen order") }
);

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
