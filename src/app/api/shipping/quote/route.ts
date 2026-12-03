import { NextResponse } from "next/server";
import { z } from "zod";
import { calculateShipping } from "@/lib/shipping";
import { getProductDeliveryRates, getShippingSettings } from "@/server/settings/shipping";
import { withPublicRoute, parseJsonBody } from "@/server/http";

const MAX_ITEMS = 100;

const shippingQuoteSchema = z.object({
  district: z.string().trim().max(80).optional().default(""),
  city: z.string().trim().max(80).optional().default(""),
  discount: z.coerce.number().finite().min(0).optional().default(0),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().min(0).optional().default(0),
        price: z.coerce.number().finite().min(0).optional().default(0),
        quantity: z.coerce.number().int().min(1).optional().default(1),
      })
    )
    .max(MAX_ITEMS)
    .optional()
    .default([]),
});

/**
 * POST /api/shipping/quote { district?: string, items: [{ productId, price, quantity }] }
 * Public and read-only. Uses exactly the same rule as order creation, so the
 * delivery fee a customer sees in the cart / checkout is the fee they are charged.
 */
export const POST = withPublicRoute(
  async (request) => {
    const { district, city, discount, items } = await parseJsonBody(request, shippingQuoteSchema);

    const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const [settings, rates] = await Promise.all([
      getShippingSettings(),
      getProductDeliveryRates(items.map((i) => i.productId)),
    ]);

    const quote = calculateShipping({
      // Free delivery is judged on what the customer actually pays for the goods (after a promo).
      subtotal: Math.max(0, subtotal - discount),
      district,
      city,
      settings,
      itemRates: items.map((i) => rates.get(i.productId) ?? {}),
    });

    return NextResponse.json(
      { quote, subtotal },
      { headers: { "Cache-Control": "private, no-transform" } }
    );
  },
  { autoConnectDb: false, defaultErrorMessage: "Could not calculate delivery." }
);
