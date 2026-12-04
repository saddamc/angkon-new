import { NextRequest, NextResponse } from "next/server";
import { withAdminRoute } from "@/server/http/with-admin-route";
import {
  listOrderEmailDeliveries,
  retryOrderEmailDelivery,
} from "@/server/orders/services/order-email.service";

export const dynamic = "force-dynamic";

const adminGet = withAdminRoute(async (_request, context) => {
  const orderNumber = String(context.params?.id || "").trim();
  const deliveries = await listOrderEmailDeliveries(orderNumber);

  return NextResponse.json(
    { ok: true, deliveries },
    { headers: { "Cache-Control": "no-store" } }
  );
});

const adminPost = withAdminRoute(async (request: NextRequest, context) => {
  const orderNumber = String(context.params?.id || "").trim();
  const body = (await request.json().catch(() => ({}))) as { deliveryId?: string };
  const deliveryId = typeof body.deliveryId === "string" ? body.deliveryId.trim() : "";

  if (!deliveryId) {
    return NextResponse.json({ ok: false, error: "deliveryId is required." }, { status: 400 });
  }

  const result = await retryOrderEmailDelivery(orderNumber, deliveryId, context.user);

  return NextResponse.json(result, {
    status: result.ok ? 200 : 400,
    headers: { "Cache-Control": "no-store" },
  });
});

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteCtx) {
  return adminGet(request, context);
}

export async function POST(request: NextRequest, context: RouteCtx) {
  return adminPost(request, context);
}
