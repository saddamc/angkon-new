import { NextResponse } from "next/server";
import { z } from "zod";
import { Settings } from "@/models/Settings";
import { withAdminRoute, parseJsonBody } from "@/server/http";

const DEFAULT_PROMO = {
  enabled: false,
  image: "",
  link: "",
};

const promoSchema = z.object({
  enabled: z.boolean().optional().default(false),
  image: z.string().trim().optional().default(""),
  link: z.string().trim().optional().default(""),
});

export const GET = withAdminRoute(async () => {
  const setting = await Settings.findOne({ key: "promo" }).lean();
  if (!setting || !setting.value) {
    return NextResponse.json(DEFAULT_PROMO);
  }
  return NextResponse.json(setting.value);
});

export const POST = withAdminRoute(async (request) => {
  const promo = await parseJsonBody(request, promoSchema);

  await Settings.findOneAndUpdate(
    { key: "promo" },
    { $set: { value: promo } },
    { upsert: true, returnDocument: "after" }
  );

  return NextResponse.json({ success: true, promo });
});
