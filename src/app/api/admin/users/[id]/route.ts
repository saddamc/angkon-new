import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { User } from "@/models/User";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { normalizeEmail } from "@/server/auth/auth";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";

const updateAdminUserSchema = z
  .object({
    role: z
      .string()
      .trim()
      .toLowerCase()
      .refine((v) => v === "admin" || v === "superadmin", "Role must be admin or superadmin.")
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.role !== undefined || data.isActive !== undefined, {
    message: "Nothing to update.",
  });

const adminPatch = withAdminRoute(
  async (request, auth) => {
    const id = String(auth.params?.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw Errors.badRequest("Invalid administrator id.");
    }

    const { role: nextRole, isActive: nextActive } = await parseJsonBody(
      request,
      updateAdminUserSchema
    );

    const target = await User.findById(id).select("-password");
    if (!target || (target.role !== "admin" && target.role !== "superadmin")) {
      throw Errors.notFound("Administrator not found.");
    }

    // An administrator cannot lock themselves out.
    const me = auth.user.toLowerCase();
    const isSelf =
      normalizeEmail(target.email) === me || String(target.name || "").toLowerCase() === me;
    if (isSelf && (nextRole !== undefined || nextActive === false)) {
      throw Errors.badRequest("You cannot change your own role or suspend your own account.");
    }

    // Never allow the last active super admin to be demoted or suspended.
    const losingSuper =
      target.role === "superadmin" &&
      target.isActive !== false &&
      ((nextRole !== undefined && nextRole !== "superadmin") || nextActive === false);
    if (losingSuper) {
      const remaining = await User.countDocuments({
        _id: { $ne: target._id },
        role: "superadmin",
        isActive: { $ne: false },
      });
      if (remaining === 0) {
        throw Errors.badRequest("At least one active super administrator must remain.");
      }
    }

    const before = { role: target.role, isActive: target.isActive !== false };
    if (nextRole !== undefined) target.role = nextRole;
    if (nextActive !== undefined) target.isActive = Boolean(nextActive);
    await target.save();

    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user,
      action: "admin.user.update",
      targetType: "admin",
      targetId: target.email,
      before,
      after: { role: target.role, isActive: target.isActive !== false },
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

    return NextResponse.json(
      {
        ok: true,
        user: {
          id: String(target._id),
          name: target.name,
          email: target.email,
          phone: target.phone || "",
          role: target.role,
          isActive: target.isActive !== false,
          emailVerified: Boolean(target.emailVerified),
          createdAt: target.createdAt,
          updatedAt: target.updatedAt,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  },
  { superAdminOnly: true }
);

// PATCH /api/admin/users/[id] — change role or suspend / reactivate an admin.
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPatch(request, context);
}
