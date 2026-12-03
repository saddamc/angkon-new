import { NextResponse } from "next/server";
import { z } from "zod";
import { User } from "@/models/User";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { hashPassword, verifyPassword } from "@/server/auth/auth";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required."),
    newPassword: z
      .string()
      .min(8, "New password must be between 8 and 128 characters.")
      .max(128, "New password must be between 8 and 128 characters."),
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "The new password must be different from the current password.",
    path: ["newPassword"],
  });

// POST /api/admin/profile/password — change the signed-in administrator's password.
export const POST = withAdminRoute(async (request, auth) => {
  const ip = clientIp(request);
  const limit = await rateLimit(`admin-profile-password:ip:${hashIp(ip)}`, 5, 15 * 60, {
    failClosed: true,
  });
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many password change attempts. Please wait a few minutes before trying again."
    );
  }

  const { currentPassword, newPassword } = await parseJsonBody(request, changePasswordSchema);

  const identifier = auth.user.trim();
  const user = await User.findOne({
    $or: [{ email: identifier.toLowerCase() }, { name: identifier }],
    role: { $in: ["admin", "superadmin"] },
  }).select("+password");

  if (!user) {
    throw Errors.notFound("Administrator account not found.");
  }
  if (!user.password || !verifyPassword(currentPassword, user.password)) {
    throw Errors.unauthorized("Current password is incorrect.");
  }

  user.password = hashPassword(newPassword);
  await user.save();

  await AdminAuditLog.create({
    tenantId: auth.tenantId,
    actor: auth.user,
    action: "admin.profile.password",
    targetType: "admin",
    targetId: user.email,
    before: null,
    after: { changedAt: new Date().toISOString() },
    ip,
    userAgent: request.headers.get("user-agent") || "",
  }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
});
