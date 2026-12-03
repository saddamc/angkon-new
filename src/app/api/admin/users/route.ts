import { NextResponse } from "next/server";
import { z } from "zod";
import { User } from "@/models/User";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { EMAIL_REGEX, hashPassword, normalizeEmail } from "@/server/auth/auth";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

const PHONE_REGEX = /^[0-9+\-\s()]{6,20}$/;

const createAdminUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be between 2 and 80 characters.")
    .max(80, "Name must be between 2 and 80 characters."),
  email: z
    .string()
    .transform((v) => normalizeEmail(v))
    .refine((v) => EMAIL_REGEX.test(v), "Enter a valid email address."),
  phone: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((v) => !v || PHONE_REGEX.test(v), "Enter a valid phone number."),
  password: z
    .string()
    .min(8, "Password must be between 8 and 128 characters.")
    .max(128, "Password must be between 8 and 128 characters."),
  role: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .default("admin")
    .refine((v) => v === "admin" || v === "superadmin", "Role must be admin or superadmin."),
});

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  isActive: boolean;
  emailVerified: boolean;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

function toRow(user: {
  _id: unknown;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  isActive?: boolean;
  emailVerified?: boolean;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
}): AdminUserRow {
  return {
    id: String(user._id),
    name: String(user.name || ""),
    email: String(user.email || ""),
    phone: String(user.phone || ""),
    role: String(user.role || "admin"),
    isActive: user.isActive !== false,
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt ?? null,
    updatedAt: user.updatedAt ?? null,
  };
}

// GET /api/admin/users — list administrators (super admin only).
export const GET = withAdminRoute(
  async (_request, auth) => {
    const users = await User.find({ role: { $in: ["admin", "superadmin"] } })
      .select("-password")
      .sort({ role: -1, createdAt: 1 })
      .lean();

    return NextResponse.json(
      {
        me: { role: auth.role, identifier: auth.user },
        users: users.map(toRow),
      },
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

    const { name, email, phone, password, role } = await parseJsonBody(request, createAdminUserSchema);

    const existing = await User.findOne({ email }).select("_id").lean();
    if (existing) {
      throw Errors.conflict("An account with that email already exists.");
    }

    const created = await User.create({
      name,
      email,
      phone,
      password: hashPassword(password),
      role,
      isActive: true,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      source: "admin",
    });

    await AdminAuditLog.create({
      tenantId: auth.tenantId,
      actor: auth.user,
      action: "admin.user.create",
      targetType: "admin",
      targetId: email,
      before: null,
      after: { name, email, role },
      ip,
      userAgent: request.headers.get("user-agent") || "",
    }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

    return NextResponse.json(
      { ok: true, user: toRow(created) },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  },
  { superAdminOnly: true }
);
