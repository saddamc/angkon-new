import { NextResponse } from "next/server";
import { z } from "zod";
import { Settings } from "@/models/Settings";
import { revalidateStorefront } from "@/server/catalog/catalog-sync";
import {
  getShippingSettings,
  SHIPPING_SETTINGS_KEY,
  invalidateShippingSettingsCache,
} from "@/server/settings/shipping";
import { withAdminRoute, parseJsonBody } from "@/server/http";

const MAX_AMOUNT = 1_000_000;

function shippingAmount(label: string) {
  return z.coerce
    .number({ message: `${label} must be a number from 0 to ${MAX_AMOUNT.toLocaleString("en-US")}.` })
    .finite()
    .min(0, `${label} must be a number from 0 to ${MAX_AMOUNT.toLocaleString("en-US")}.`)
    .max(MAX_AMOUNT, `${label} must be a number from 0 to ${MAX_AMOUNT.toLocaleString("en-US")}.`)
    .transform((n) => Math.round(n));
}

const shippingSchema = z.object({
  insideDhaka: shippingAmount("Inside Dhaka delivery"),
  nearDhaka: shippingAmount("Gazipur / Narayanganj / Savar delivery"),
  outsideDhaka: shippingAmount("Outside Dhaka delivery"),
  freeDeliveryThreshold: shippingAmount("Free delivery threshold"),
});

export const GET = withAdminRoute(
  async () => {
    const settings = await getShippingSettings();
    return NextResponse.json(settings, { headers: { "Cache-Control": "no-store" } });
  },
  { autoConnectDb: false }
);

export const POST = withAdminRoute(async (request) => {
  const values = await parseJsonBody(request, shippingSchema);

  await Settings.findOneAndUpdate(
    { key: SHIPPING_SETTINGS_KEY },
    { $set: { value: values } },
    { upsert: true, returnDocument: "after" }
  );

  invalidateShippingSettingsCache();

  // Pages that print these prices (shipping, delivery-time, terms) refresh right away.
  revalidateStorefront();

  return NextResponse.json({ success: true, shipping: values });
});
