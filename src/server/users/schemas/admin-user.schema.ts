import { z } from "zod";
import { EMAIL_REGEX, normalizeEmail } from "@/server/auth/auth";

/** Request bodies of the administrator account routes (/api/admin/users/**). */

const PHONE_REGEX = /^[0-9+\-\s()]{6,20}$/;

/** POST /api/admin/users */
export const createAdminUserSchema = z.object({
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

export type CreateAdminUserInput = z.infer<typeof createAdminUserSchema>;

/** PATCH /api/admin/users/[id] */
export const updateAdminUserSchema = z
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

export type UpdateAdminUserInput = z.infer<typeof updateAdminUserSchema>;

/** POST /api/admin/users/[id]/password */
export const resetAdminPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, "New password must be between 8 and 128 characters.")
    .max(128, "New password must be between 8 and 128 characters."),
});
