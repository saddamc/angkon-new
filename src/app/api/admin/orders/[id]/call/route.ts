import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { recordOrderCallOutcome } from "@/server/orders/services/order-call-confirmation.service";

const callSchema = z.object({
  outcome: z.enum(["confirmed", "no_answer"]),
  note: z.string().trim().max(500).optional(),
});

// POST /api/admin/orders/[id]/call — record a confirmation call to a COD customer.
// Logic: src/server/orders/services/order-call-confirmation.service.ts
const adminPost = withAdminRoute(async (request, auth) => {
  const body = await parseJsonBody(request, callSchema);
  const result = await recordOrderCallOutcome(String(auth.params?.id || ""), body, {
    user: auth.user,
    tenantId: auth.tenantId,
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent") || "",
  });
  return NextResponse.json(result.data, { status: result.status, headers: result.headers });
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
