import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";
import { resetAdminPasswordSchema } from "@/server/users/schemas/admin-user.schema";
import { assertAdminUserId, resetAdminUserPassword } from "@/server/users/services/admin-user.service";

// Logic: src/server/users/services/admin-user.service.ts
const adminPasswordReset = withAdminRoute(
  async (request, auth) => {
    const ip = clientIp(request);
    const limit = await rateLimit(`admin-user-password:ip:${hashIp(ip)}`, 10, 15 * 60, {
      failClosed: true,
    });
    if (!limit.allowed) {
      return createRateLimitResponse(limit, "Too many password resets. Please wait a few minutes.");
    }

    const id = String(auth.params?.id || "");
    assertAdminUserId(id);

    const { newPassword } = await parseJsonBody(request, resetAdminPasswordSchema);
    await resetAdminUserPassword(id, newPassword, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip,
      userAgent: request.headers.get("user-agent") || "",
    });

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  },
  { superAdminOnly: true }
);

// POST /api/admin/users/[id]/password — reset another administrator's password.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPasswordReset(request, context);
}
