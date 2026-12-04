import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { updateAdminUserSchema } from "@/server/users/schemas/admin-user.schema";
import { assertAdminUserId, updateAdminUser } from "@/server/users/services/admin-user.service";

// Logic: src/server/users/services/admin-user.service.ts
const adminPatch = withAdminRoute(
  async (request, auth) => {
    const id = String(auth.params?.id || "");
    assertAdminUserId(id);

    const change = await parseJsonBody(request, updateAdminUserSchema);
    const user = await updateAdminUser(id, change, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });

    return NextResponse.json({ ok: true, user }, { headers: { "Cache-Control": "no-store" } });
  },
  { superAdminOnly: true }
);

// PATCH /api/admin/users/[id] — change role or suspend / reactivate an admin.
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPatch(request, context);
}
