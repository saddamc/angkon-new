import mongoose from "mongoose";
import { User } from "@/models/User";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { hashPassword, normalizeEmail } from "@/server/auth/auth";
import { Errors } from "@/server/http/api-errors";
import type { CreateAdminUserInput, UpdateAdminUserInput } from "../schemas/admin-user.schema";

/**
 * Administrator accounts (super admin only, behind /api/admin/users/**):
 * list, create, change role / suspend, and reset a password. Every change is
 * written to the admin audit log; a password is never logged or returned.
 * Failures throw `Errors.*`, which withAdminRoute turns into JSON responses.
 */

/** Who is acting, taken from the admin session and the request by the route. */
export interface AdminUserActor {
  user: string;
  tenantId: string;
  ip: string;
  userAgent: string;
}

export interface AdminUserRow {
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

/** Throws 400 unless `id` is a valid ObjectId. The routes call it before reading the body. */
export function assertAdminUserId(id: string): void {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw Errors.badRequest("Invalid administrator id.");
  }
}

function writeAudit(entry: Record<string, unknown>) {
  return AdminAuditLog.create(entry).catch((auditErr) =>
    console.warn("Admin audit log write failed:", auditErr)
  );
}

/** All admin and super admin accounts, super admins first, without passwords. */
export async function listAdminUsers(): Promise<AdminUserRow[]> {
  const users = await User.find({ role: { $in: ["admin", "superadmin"] } })
    .select("-password")
    .sort({ role: -1, createdAt: 1 })
    .lean();
  return users.map(toRow);
}

/** Creates a verified administrator. Throws 409 when the email already has an account. */
export async function createAdminUser(
  input: CreateAdminUserInput,
  actor: AdminUserActor
): Promise<AdminUserRow> {
  const { name, email, phone, password, role } = input;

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

  await writeAudit({
    tenantId: actor.tenantId,
    actor: actor.user,
    action: "admin.user.create",
    targetType: "admin",
    targetId: email,
    before: null,
    after: { name, email, role },
    ip: actor.ip,
    userAgent: actor.userAgent,
  });

  return toRow(created);
}

/**
 * Changes an administrator's role and/or active state. An admin cannot change
 * their own role or suspend themselves, and the last active super admin can
 * be neither demoted nor suspended.
 */
export async function updateAdminUser(
  id: string,
  change: UpdateAdminUserInput,
  actor: AdminUserActor
) {
  const { role: nextRole, isActive: nextActive } = change;

  const target = await User.findById(id).select("-password");
  if (!target || (target.role !== "admin" && target.role !== "superadmin")) {
    throw Errors.notFound("Administrator not found.");
  }

  // An administrator cannot lock themselves out.
  const me = actor.user.toLowerCase();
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

  await writeAudit({
    tenantId: actor.tenantId,
    actor: actor.user,
    action: "admin.user.update",
    targetType: "admin",
    targetId: target.email,
    before,
    after: { role: target.role, isActive: target.isActive !== false },
    ip: actor.ip,
    userAgent: actor.userAgent,
  });

  return {
    id: String(target._id),
    name: target.name,
    email: target.email,
    phone: target.phone || "",
    role: target.role,
    isActive: target.isActive !== false,
    emailVerified: Boolean(target.emailVerified),
    createdAt: target.createdAt,
    updatedAt: target.updatedAt,
  };
}

/** Replaces another administrator's password with a hash of `newPassword`. */
export async function resetAdminUserPassword(
  id: string,
  newPassword: string,
  actor: AdminUserActor
): Promise<void> {
  const target = await User.findById(id).select("+password");
  if (!target || (target.role !== "admin" && target.role !== "superadmin")) {
    throw Errors.notFound("Administrator not found.");
  }

  target.password = hashPassword(newPassword);
  await target.save();

  await writeAudit({
    tenantId: actor.tenantId,
    actor: actor.user,
    action: "admin.user.password",
    targetType: "admin",
    targetId: target.email,
    before: null,
    after: { resetAt: new Date().toISOString() },
    ip: actor.ip,
    userAgent: actor.userAgent,
  });
}
