import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { Order } from "@/models/Order";
import { withAdminRoute, parseJsonBody, Errors } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";

const addNoteSchema = z.object({
  text: z.string().trim().min(1, "Note text is required.").max(1000),
});

const adminPost = withAdminRoute(async (request, auth) => {
  const id = String(auth.params?.id || "");
  const { text } = await parseJsonBody(request, addNoteSchema);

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
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent") || "",
  }).catch((auditErr) => console.warn("Admin audit log write failed:", auditErr));

  return NextResponse.json({
    ok: true,
    note: noteEntry,
    adminNotes: updated.adminNotes || [],
  });
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
