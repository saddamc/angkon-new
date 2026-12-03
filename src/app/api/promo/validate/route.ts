import { NextResponse } from "next/server";
import { z } from "zod";
import { getCheckoutSettings } from "@/server/settings/checkout-settings";
import { withPublicRoute, parseJsonBody } from "@/server/http";
import { clientIp, hashIp, rateLimit, createRateLimitResponse } from "@/server/security/rate-limit";

export const dynamic = "force-dynamic";

const validatePromoSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Please enter a promo code.")
    .transform((v) => v.toUpperCase()),
  subtotal: z.coerce.number().finite().min(0).optional().default(0),
});

/**
 * POST /api/promo/validate { code, subtotal }
 * Validates a promo code against active store discounts.
 * Rate-limited to prevent brute-force discount code guessing.
 */
export const POST = withPublicRoute(
  async (request) => {
    const ip = clientIp(request);
    const limit = await rateLimit(`promo-validate:ip:${hashIp(ip)}`, 20, 60);
    if (!limit.allowed) {
      return createRateLimitResponse(
        limit,
        "Too many promo code attempts. Please wait a minute before trying again."
      );
    }

    const { code, subtotal } = await parseJsonBody(request, validatePromoSchema);
    const settings = await getCheckoutSettings();

    if (!settings.enablePromoCodes) {
      return NextResponse.json(
        { valid: false, error: "Promo code discounts are currently disabled." },
        { status: 400 }
      );
    }

    const promo = settings.promoCodes.find((p) => p.code.toUpperCase() === code);
    if (!promo || !promo.active) {
      return NextResponse.json(
        { valid: false, error: "Invalid or expired promo code." },
        { status: 404 }
      );
    }

    if (promo.minSpend && subtotal < promo.minSpend) {
      return NextResponse.json(
        {
          valid: false,
          error: `Minimum order amount of ৳${promo.minSpend.toLocaleString()} is required for code ${promo.code}.`,
        },
        { status: 400 }
      );
    }

    const discount =
      promo.type === "percentage"
        ? Math.round((subtotal * promo.value) / 100)
        : Math.min(subtotal, promo.value);

    return NextResponse.json({
      valid: true,
      code: promo.code,
      type: promo.type,
      value: promo.value,
      discount,
      minSpend: promo.minSpend || 0,
      description: promo.description || "",
      message:
        promo.type === "percentage"
          ? `${promo.value}% discount applied (-৳${discount.toLocaleString()})!`
          : `৳${discount.toLocaleString()} flat discount applied!`,
    });
  },
  { autoConnectDb: false, defaultErrorMessage: "Failed to validate promo code." }
);
