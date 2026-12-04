import crypto from "crypto";
import mongoose from "mongoose";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { Order } from "@/models/Order";
import { Errors } from "@/server/http";
import type { AdminOrderActor } from "./admin-order-update.service";

/** Appends an internal admin note to an order and records it in the audit log. */
export async function addOrderAdminNote(id: string, text: string, auth: AdminOrderActor) {
  const query = mongoose.Types.ObjectId.isValid(id)
    ? { $or: [{ orderNumber: id }, { _id: id }] }
    : { orderNumber: id };

  const noteEntry = {
    id: crypto.randomUUID(),
    text,
    actor: auth.user,
    at: new Date(),
  };

  const updated = await Order.findOneAndUpdate(
    query,
    { $push: { adminNotes: noteEntry } },
    { returnDocument: "after" }
  ).lean();

  if (!updated) {
    throw Errors.notFound("Order not found");
  }

  await AdminAuditLog.create({
    tenantId: auth.tenantId,
    actor: auth.user,
    action: "order.admin_note.add",
    targetType: "order",
    targetId: updated.orderNumber,
    before: null,
    after: { noteId: noteEntry.id, text },
    ip: auth.ip,
    userAgent: auth.userAgent,
  }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

  return {
    ok: true,
    note: noteEntry,
    adminNotes: updated.adminNotes || [],
  };
}
