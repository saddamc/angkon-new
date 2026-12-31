import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";
import { courierService } from "@/server/courier";
import { clientIp } from "@/server/security/rate-limit";
import {
  getOrderShipmentView,
  parseCourierProviderMeta,
  updateManualDelivery,
} from "@/server/orders/services/order-shipment.service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET — consignments, provider statuses, financials, and booking eligibility for an order. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const result = await getOrderShipmentView(id);
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("GET /api/admin/orders/[id]/shipment error:", error);
    return NextResponse.json({ error: "Shipment history is unavailable." }, { status: 503 });
  }
}

/** POST — create one consignment via CourierService (enforces Rules 1-12 on backend). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    await connectToDatabase();

    const providerMeta = parseCourierProviderMeta(body);

    const result = await courierService.bookShipment({
      orderIdOrNumber: id,
      provider: typeof body.provider === "string" ? body.provider : undefined,
      note: typeof body.note === "string" ? body.note : undefined,
      confirmLiveBooking: body.confirmLiveBooking === true,
      recipient:
        body.recipient && typeof body.recipient === "object"
          ? (body.recipient as Record<string, unknown>)
          : undefined,
      allowCodFallback: body.allowCodFallback === true,
      expectedCodAmount: Number.isFinite(body.expectedCodAmount) ? body.expectedCodAmount : undefined,
      confirmSecondParcel: body.confirmSecondParcel === true,
      providerMeta,
      actor: auth.user || "admin",
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, error: result.error, issues: result.issues ?? [] },
        { status: result.status }
      );
    }

    return NextResponse.json({
      ok: true,
      existing: result.existing ?? false,
      shipment: result.shipment,
      customer: result.customer,
      orderStatus: result.orderStatus,
      codAmount: result.codAmount,
    });
  } catch (error) {
    console.error("POST /api/admin/orders/[id]/shipment error:", error);
    return NextResponse.json(
      { error: "Could not create the courier consignment." },
      { status: 500 }
    );
  }
}

/** DELETE — cancel an active shipment consignment with full audit trail. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    await connectToDatabase();

    const result = await courierService.cancelShipment({
      orderIdOrNumber: id,
      shipmentId: typeof body.shipmentId === "string" ? body.shipmentId : undefined,
      reason: typeof body.reason === "string" ? body.reason : undefined,
      actor: auth.user || "admin",
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
      confirmExternalCancellation: body.confirmExternalCancellation === true,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("DELETE /api/admin/orders/[id]/shipment error:", error);
    return NextResponse.json(
      { error: "Could not cancel courier consignment." },
      { status: 500 }
    );
  }
}

/** PATCH — save manual courier milestones, tracking, or switch to manual delivery with audit trail. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSessionCore(request);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));

    if (body.action === "request_return") {
      await connectToDatabase();
      const result = await courierService.requestReturn({
        orderIdOrNumber: id,
        reason: typeof body.reason === "string" ? body.reason : undefined,
        actor: auth.user || "admin",
        tenantId: auth.tenantId,
        ip: clientIp(request),
        userAgent: request.headers.get("user-agent") || "",
      });
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, code: result.code, error: result.error },
          { status: result.status }
        );
      }
      return NextResponse.json(result);
    }

    if (body.action === "confirm_physical_return") {
      await connectToDatabase();
      const outcome =
        body.inspectionOutcome === "damaged" ? "damaged" : "restockable";
      const result = await courierService.confirmPhysicalReturn({
        orderIdOrNumber: id,
        inspectionOutcome: outcome,
        inspectionNote:
          typeof body.inspectionNote === "string" ? body.inspectionNote : undefined,
        actor: auth.user || "admin",
        tenantId: auth.tenantId,
        ip: clientIp(request),
        userAgent: request.headers.get("user-agent") || "",
      });
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, code: result.code, error: result.error },
          { status: result.status }
        );
      }
      return NextResponse.json(result);
    }

    const result = await updateManualDelivery(id, body, {
      user: auth.user,
      tenantId: auth.tenantId,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent") || "",
    });
    return NextResponse.json(result.data, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error("PATCH /api/admin/orders/[id]/shipment error:", error);
    return NextResponse.json(
      { error: "Could not save delivery information." },
      { status: 500 }
    );
  }
}
