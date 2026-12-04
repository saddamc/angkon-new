import { NextResponse } from "next/server";
import { z } from "zod";

/**
 * Request bodies of the customer payment routes and the admin gateway refund
 * (audit H-7). They keep the old error messages for the cases the routes
 * already refused, and add type and length checks: an idempotency key that is
 * not text used to crash the lookup with a 500, and `true` passed as a refund
 * amount used to become 1.
 */

const IDEMPOTENCY_KEY = z
  .string({ error: "idempotencyKey must be text." })
  .trim()
  .max(128, "idempotencyKey must be at most 128 characters.")
  .nullish();

/** POST /api/payments/sslcommerz/initiate */
export const initiatePaymentBodySchema = z.looseObject({
  orderNumber: z
    .string({ error: "Order number is required." })
    .trim()
    .min(1, "Order number is required.")
    .max(64, "Order number must be at most 64 characters."),
  idempotencyKey: IDEMPOTENCY_KEY,
});

/** POST /api/payments/[attemptId]/retry (the status page sends no body). */
export const retryPaymentBodySchema = z.looseObject({
  idempotencyKey: IDEMPOTENCY_KEY,
});

const REFUND_AMOUNT_MESSAGE = "Valid refund amount is required.";

/** POST /api/payments/[attemptId]/refund: a positive amount and a reason. */
export const refundPaymentBodySchema = z.looseObject({
  amount: z
    .union([z.number(), z.string().trim().min(1).max(20)], { error: REFUND_AMOUNT_MESSAGE })
    .transform((v) => Number(v))
    .refine((v) => Number.isFinite(v) && v > 0, REFUND_AMOUNT_MESSAGE),
  reason: z
    .string({ error: "Refund reason is required." })
    .trim()
    .min(1, "Refund reason is required.")
    .max(500, "Refund reason must be at most 500 characters."),
  idempotencyKey: IDEMPOTENCY_KEY,
});

export type PaymentBodyResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

/**
 * Checks a parsed JSON body. A body that is not an object is checked as `{}`,
 * as the routes did before. A failure becomes the routes' usual
 * `{ ok: false, error }` body with status 400 and `code: "VALIDATION_ERROR"`.
 */
export function readPaymentBody<S extends z.ZodType>(
  schema: S,
  body: unknown
): PaymentBodyResult<z.infer<S>> {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const message = parsed.error.issues[0]?.message || "Invalid request body.";
  return {
    ok: false,
    response: NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", error: message },
      { status: 400 }
    ),
  };
}
