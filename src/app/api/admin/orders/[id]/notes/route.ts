import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAdminRoute, parseJsonBody } from "@/server/http";
import { clientIp } from "@/server/security/rate-limit";
import { addOrderAdminNote } from "@/server/orders/services/order-notes.service";

const addNoteSchema = z.object({
  text: z.string().trim().min(1, "Note text is required.").max(1000),
});

const adminPost = withAdminRoute(async (request, auth) => {
  const id = String(auth.params?.id || "");
  const { text } = await parseJsonBody(request, addNoteSchema);
  const result = await addOrderAdminNote(id, text, {
    user: auth.user,
    tenantId: auth.tenantId,
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent") || "",
  });
  return NextResponse.json(result);
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return adminPost(request, context);
}
