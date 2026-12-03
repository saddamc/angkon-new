import { NextResponse } from "next/server";
import { z } from "zod";
import { User } from "@/models/User";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { createAdminToken } from "@/server/auth/admin-auth";
import { EMAIL_REGEX, normalizeEmail } from "@/server/auth/auth";
import { getServerConfig } from "@/server/env/config";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

const PHONE_REGEX = /^[0-9+\-\s()]{6,20}$/;
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, "Name must be between 2 and 80 characters.").max(80, "Name must be between 2 and 80 characters.").optional(),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
});

interface ProfileShape {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  emailVerified: boolean;
  createdAt?: Date | string | null;
}

async function findAdminUser(identifier?: string) {
  const raw = String(identifier || "").trim();
  if (!raw) return null;
  return User.findOne({
    $or: [{ email: raw.toLowerCase() }, { name: raw }],
    role: { $in: ["admin", "superadmin"] },
  });
}

function toProfile(user: {
  _id: unknown;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  emailVerified?: boolean;
  createdAt?: Date | string | null;
}): ProfileShape {
  return {
    id: String(user._id),
    name: String(user.name || ""),
    email: String(user.email || ""),
    phone: String(user.phone || ""),
    role: String(user.role || "admin"),
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt ?? null,
  };
}

// GET /api/admin/profile — the signed-in administrator's own profile.
export const GET = withAdminRoute(async (_request, auth) => {
  const user = await findAdminUser(auth.user);
  if (!user) {
    throw Errors.notFound("Administrator account not found.");
  }
  return NextResponse.json(
    { profile: toProfile(user) },
    { headers: { "Cache-Control": "no-store" } }
  );
});

// PATCH /api/admin/profile — update name, email and phone.
export const PATCH = withAdminRoute(async (request, auth) => {
  const ip = clientIp(request);
  const limit = await rateLimit(`admin-profile-update:ip:${hashIp(ip)}`, 20, 60 * 60, {
    failClosed: true,
  });
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many profile changes from this network. Please wait before trying again."
    );
  }

  const body = await parseJsonBody(request, updateProfileSchema);
  const user = await findAdminUser(auth.user);
  if (!user) {
    throw Errors.notFound("Administrator account not found.");
  }

  const name = (body.name ?? String(user.name ?? "")).trim();
  const email = normalizeEmail(body.email ?? String(user.email ?? ""));
  const phone = (body.phone ?? String(user.phone ?? "")).trim();

  if (name.length < 2 || name.length > 80) {
    throw Errors.badRequest("Name must be between 2 and 80 characters.");
  }
  if (!EMAIL_REGEX.test(email)) {
    throw Errors.badRequest("Enter a valid email address.");
  }
  if (phone && !PHONE_REGEX.test(phone)) {
    throw Errors.badRequest("Enter a valid phone number (6–20 digits, +, -, spaces allowed).");
  }

  const emailChanged = email !== normalizeEmail(user.email);
  if (emailChanged) {
    const existing = await User.findOne({ email, _id: { $ne: user._id } })
      .select("_id")
      .lean();
    if (existing) {
      throw Errors.conflict("That email address is already used by another account.");
    }
  }

  const before = { name: user.name, email: user.email, phone: user.phone };
  user.name = name;
  user.email = email;
  user.phone = phone;
  if (emailChanged) {
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
  }
  await user.save();

  await AdminAuditLog.create({
    tenantId: auth.tenantId,
    actor: auth.user,
    action: "admin.profile.update",
    targetType: "admin",
    targetId: email,
    before,
    after: { name, email, phone },
    ip,
    userAgent: request.headers.get("user-agent") || "",
  }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

  const response = NextResponse.json(
    { ok: true, profile: toProfile(user) },
    { headers: { "Cache-Control": "no-store" } }
  );
  const token = createAdminToken({
    sub: email,
    name,
    role: user.role,
    authorizedTenants: auth.authorizedTenants,
    defaultTenant: auth.tenantId,
    ttlSeconds: SESSION_MAX_AGE_SECONDS,
  });
  response.cookies.set("nb_admin_token", token, {
    httpOnly: true,
    secure: getServerConfig().env.nodeEnvIsProduction,
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
  });
  return response;
});
