import type { IOrder } from "@/models/Order";
import { Shipment } from "@/models/Shipment";
import { normalizeBdPhone } from "../providers/steadfast/utils";
import type { CourierMode } from "./courier-mode";

const CLOSED_STATUSES = ["cancelled", "failed", "returned", "delivered", "partial_delivered"] as const;
const SECOND_PARCEL_DAYS = 7;

/**
 * Customers often place the same order twice. Says so when another order of the
 * same phone has a parcel on the way; the admin decides if both are real.
 */
export async function findSecondParcel(
  order: Pick<IOrder, "_id">,
  phone: string,
  mode: CourierMode
): Promise<string | null> {
  const recipientPhone = normalizeBdPhone(phone);
  if (!recipientPhone) return null;
  const other = await Shipment.findOne({
    recipientPhone,
    orderId: { $ne: order._id },
    mode,
    status: { $nin: [...CLOSED_STATUSES] },
    createdAt: { $gte: new Date(Date.now() - SECOND_PARCEL_DAYS * 86_400_000) },
  })
    .sort({ createdAt: -1 })
    .select("orderNumber codAmount")
    .lean();
  if (!other) return null;
  return `Order ${other.orderNumber} already has a parcel on the way to this phone number (COD ৳${Number(other.codAmount || 0).toLocaleString("en-US")}). Check that the customer did not place the same order twice.`;
}

/** Everything a parcel is made from. If it differs, the order was changed. */
export function bookingSnapshot(order: IOrder): string {
  const { fullName, phone, address, city, district, postalCode } = order.customer;
  return JSON.stringify([
    order.orderStatus,
    order.paymentMethod,
    order.paymentStatus,
    order.total,
    order.paidAmount ?? 0,
    order.cancellationRequest?.status ?? "",
    order.callConfirmation?.status ?? "",
    [fullName, phone, address, city, district, postalCode].map((value) => value ?? ""),
  ]);
}
