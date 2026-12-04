import { NextResponse } from "next/server";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";
import { createAdminUserSchema } from "@/server/users/schemas/admin-user.schema";
import { createAdminUser, listAdminUsers } from "@/server/users/services/admin-user.service";

// Logic: src/server/users/services/admin-user.service.ts

// GET /api/admin/users — list administrators (super admin only).
export const GET = withAdminRoute(
  async (_request, auth) => {
    const users = await listAdminUsers();
    return NextResponse.json(
      { me: { role: auth.role, identifier: auth.user }, users },
      { headers: { "Cache-Control": "no-store" } }
    );
  },
  { superAdminOnly: true }
);

// POST /api/admin/users — create an administrator (super admin only).
export const POST = withAdminRoute(
  async (request, auth) => {
    const ip = clientIp(request);
    const limit = await rateLimit(`admin-user-create:ip:${hashIp(ip)}`, 20, 60 * 60, {
      failClosed: true,
    });
    if (!limit.allowed) {
      return createRateLimitResponse(limit, "Too many administrator accounts created. Please wait.");
    }

    const input = await parseJsonBody(request, createAdminUserSchema);
    const user = await createAdminUser(input, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip,
      userAgent: request.headers.get("user-agent") || "",
    });

    return NextResponse.json(
      { ok: true, user },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  },
  { superAdminOnly: true }
);
