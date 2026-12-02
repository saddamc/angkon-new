import { Types } from "mongoose";

/** Guards route params before Mongoose casts them (invalid ids must be 400/404, not 500). */
export function isValidObjectId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return /^[0-9a-fA-F]{24}$/.test(trimmed) && Types.ObjectId.isValid(trimmed);
}
