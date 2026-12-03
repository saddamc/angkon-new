import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { User } from "@/models/User";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { hashPassword } from "@/server/auth/auth";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

const resetPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, "New password must be between 8 and 128 characters.")
    .max(128, "New password must be between 8 and 128 characters."),
});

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
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw Errors.badRequest("Invalid administrator id.");
    }

    const { newPassword } = await parseJsonBody(request, resetPasswordSchema);

    const target = await User.findById(id).select("+password");
    if (!target || (target.role !== "admin" && target.role !== "superadmin")) {
      throw Errors.notFound("Administrator not found.");
    }

    target.password = hashPassword(newPassword);
    await target.save();

    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user,
      action: "admin.user.password",
      targetType: "admin",
      targetId: target.email,
      before: null,
      after: { resetAt: new Date().toISOString() },
      ip,
      userAgent: request.headers.get("user-agent") || "",
    }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  },
  { superAdminOnly: true }
);

// POST /api/admin/users/[id]/password — reset another administrator's password.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPasswordReset(request, context);
}
