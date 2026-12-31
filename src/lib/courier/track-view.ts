/**
 * What the public /track page shows for an order: how far the four steps have
 * got, and a short notice when the order did not go the usual way.
 */
export interface TrackView {
  /** 1 placed, 2 confirmed, 3 in transit, 4 delivered; 0 hides the steps. */
  stage: number;
  notice: { title: string; text: string } | null;
}

export function getTrackView(order: {
  orderStatus?: string | null;
  shipmentStatus?: string | null;
}): TrackView {
  const status = String(order.orderStatus || "pending").toLowerCase();
  const parcel = String(order.shipmentStatus || "").toLowerCase();

  if (status === "cancelled") {
    return {
      stage: 0,
      notice: { title: "Order cancelled", text: "This order was cancelled and will not be delivered." },
    };
  }
  if (status === "refunded") {
    return { stage: 0, notice: { title: "Order refunded", text: "This order was closed and refunded." } };
  }
  if (status === "returned" || parcel === "returned" || parcel === "return_initiated") {
    return {
      stage: 0,
      notice: {
        title: "Parcel returned",
        text:
          parcel === "return_initiated"
            ? "The parcel was not delivered and is on its way back to us."
            : "The parcel was not delivered and came back to us.",
      },
    };
  }
  if (parcel === "partial_delivered") {
    return {
      stage: 4,
      notice: { title: "Partly delivered", text: "You kept some of the items; the rest are coming back to us." },
    };
  }
  if (["delivered", "completed"].includes(status) || parcel === "delivered") {
    return { stage: 4, notice: null };
  }

  let stage = 1;
  if (status === "shipped" || ["picked_up", "in_transit", "out_for_delivery"].includes(parcel)) {
    stage = 3;
  } else if (["confirmed", "processing", "ready_to_ship"].includes(status)) {
    stage = 2;
  }
  if (parcel === "delivery_failed" || parcel === "hold") {
    return {
      stage,
      notice: {
        title: "Delivery on hold",
        text: "The courier could not deliver the parcel yet. Please keep your phone on; we will contact you if needed.",
      },
    };
  }
  return { stage, notice: null };
}
