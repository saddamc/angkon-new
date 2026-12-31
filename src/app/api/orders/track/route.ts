import { NextResponse } from "next/server";
import { Order } from "@/models/Order";
import { Shipment } from "@/models/Shipment";
import { getTrackView } from "@/lib/courier/track-view";
import { getCourierTrackingUrl } from "@/lib/courier/tracking";
import { withPublicRoute } from "@/server/http";
import { clientIp, rateLimit } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

function normalizePhone(p: string): string {
  const digits = p.replace(/\D/g, "");
  // Return last 10 digits to match with or without 880 / 0
  return digits.slice(-10);
}

function maskName(name: string): string {
  if (!name) return "Valued Customer";
  const parts = name.trim().split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 2) return part;
      return part[0] + "*".repeat(part.length - 2) + part[part.length - 1];
    })
    .join(" ");
}

export const GET = withPublicRoute(
  async (req) => {
    const ip = clientIp(req);
    const rl = await rateLimit(`order-track:${ip}`, 30, 600);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many tracking requests. Please try again shortly." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds || 60) } }
      );
    }

    const { searchParams } = req.nextUrl;
    const orderNumber = (searchParams.get("orderNumber") || "").trim();
    const phone = (searchParams.get("phone") || "").trim();

    if (!orderNumber || !phone) {
      return NextResponse.json(
        { ok: false, error: "Both Order Number and Phone Number are required." },
        { status: 400 }
      );
    }

    const searchDigits = normalizePhone(phone);
    if (searchDigits.length < 8) {
      return NextResponse.json(
        { ok: false, error: "Please enter a valid phone number." },
        { status: 400 }
      );
    }

    const escapedOrderNumber = orderNumber.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const order = (await Order.findOne({
      orderNumber: { $regex: new RegExp(`^${escapedOrderNumber}$`, "i") },
    }).lean()) as {
      _id?: unknown;
      orderNumber?: string;
      createdAt?: Date | string;
      orderStatus?: string;
      status?: string;
      paymentStatus?: string;
      paymentMethod?: string;
      shipmentStatus?: string;
      courier?: string;
      trackingCode?: string;
      consignmentId?: string;
      courierIsMock?: boolean;
      courierOperatingMode?: string;
      total?: number;
      paidAmount?: number;
      billing?: { phone?: string; first_name?: string; last_name?: string; city?: string };
      shipping?: { phone?: string; city?: string };
      customer?: { phone?: string; fullName?: string; city?: string; district?: string };
      items?: Array<{ name?: string; title?: string; quantity?: number; price?: number; total?: number; image?: { src?: string } | string }>;
      line_items?: Array<{ name?: string; title?: string; quantity?: number; price?: number; total?: number; image?: { src?: string } | string }>;
    } | null;

    if (!order) {
      return NextResponse.json(
        { ok: false, error: "No order found matching this Order Number and Phone Number." },
        { status: 404 }
      );
    }

    const billingPhone = normalizePhone(order.billing?.phone || "");
    const shippingPhone = normalizePhone(order.shipping?.phone || "");
    const customerPhone = normalizePhone(order.customer?.phone || "");

    const phoneMatched =
      (billingPhone && billingPhone.endsWith(searchDigits)) ||
      (shippingPhone && shippingPhone.endsWith(searchDigits)) ||
      (customerPhone && customerPhone.endsWith(searchDigits));

    if (!phoneMatched) {
      return NextResponse.json(
        { ok: false, error: "No order found matching this Order Number and Phone Number." },
        { status: 404 }
      );
    }

    interface TrackedShipment {
      provider?: string;
      status?: string;
      trackingCode?: string;
      consignmentId?: string;
      events?: Array<{ status?: string; note?: string; at?: Date | string }>;
    }

    let activeShipment: TrackedShipment | null = null;

    if (order._id) {
      activeShipment = (await Shipment.findOne({
        orderId: order._id,
        status: { $ne: "cancelled" },
      })
        .sort({ createdAt: -1 })
        .lean()) as TrackedShipment | null;
    }

    const fullName =
      order.customer?.fullName ||
      [order.billing?.first_name, order.billing?.last_name].filter(Boolean).join(" ") ||
      "Customer";

    const trackingUrl = getCourierTrackingUrl(
      order.courier || activeShipment?.provider,
      order.trackingCode || activeShipment?.trackingCode,
      order.consignmentId || activeShipment?.consignmentId
    );

    const isMock = Boolean(
      order.courierIsMock ||
        order.courierOperatingMode === "mock" ||
        (order.trackingCode && order.trackingCode.startsWith("MOCK-"))
    );

    const rawItems = order.items || order.line_items || [];
    const items = rawItems.map((it) => ({
      name: it.name || it.title || "Product item",
      quantity: Number(it.quantity || 1),
      price: Number(it.price || it.total || 0),
      image: typeof it.image === "object" && it.image ? it.image.src || null : it.image || null,
    }));

    const total = Number(order.total || 0);
    const paidAmount = Number(order.paidAmount || (order.paymentStatus === "paid" ? total : 0));
    const orderStatus = order.orderStatus || order.status || "pending";
    const shipmentStatus =
      order.shipmentStatus || (activeShipment ? activeShipment.status : "not_booked");
    // Stage 0: cancelled or returned, so the rider collects nothing.
    const isClosed = getTrackView({ orderStatus, shipmentStatus }).stage === 0;
    const outstandingCod =
      isClosed || order.paymentStatus === "paid" ? 0 : Math.max(0, total - paidAmount);

    return NextResponse.json({
      ok: true,
      tracking: {
        orderNumber: order.orderNumber,
        createdAt: order.createdAt,
        orderStatus,
        paymentStatus: order.paymentStatus || "pending",
        paymentMethod: order.paymentMethod || "cod",
        shipmentStatus,
        courier: order.courier || (activeShipment ? activeShipment.provider : null),
        trackingCode: order.trackingCode || (activeShipment ? activeShipment.trackingCode : null),
        consignmentId: order.consignmentId || (activeShipment ? activeShipment.consignmentId : null),
        trackingUrl,
        isMock,
        recipient: {
          maskedName: maskName(fullName),
          city:
            order.customer?.city ||
            order.customer?.district ||
            order.billing?.city ||
            order.shipping?.city ||
            "Bangladesh",
        },
        financials: {
          total,
          paidAmount,
          outstandingCod,
        },
        items,
        // No notes: they hold internal text (sync reasons, admin remarks).
        events: (activeShipment?.events || []).map((ev) => ({ status: ev.status, at: ev.at })),
      },
    });
  },
  { defaultErrorMessage: "An unexpected error occurred while tracking your order." }
);
