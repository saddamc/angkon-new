import { z } from "zod";

/**
 * Request bodies of the admin order write routes.
 *
 * These schemas describe the fields each route reads. They deliberately
 * accept what the routes accepted before Zod was added: most fields are
 * `unknown` and extra keys are kept, because the services coerce and check
 * the values themselves (for example `Number(body.amount)`), and returning a
 * different error would change the API contract. The comment on each field
 * says what the service does with it. Tighten a field only together with a
 * test that shows the new error response.
 *
 * Tightened (approved): consent and override flags must be real booleans, and
 * a manual payment amount must be a number or a string. A failing field is
 * answered with 400 VALIDATION_ERROR by withAdminRoute.
 */

const field = z.unknown().optional();

/**
 * A yes/no flag. Before, any truthy value counted as yes, so the string
 * "false" switched the flag on.
 */
const flag = (name: string) =>
  z.boolean({ error: `${name} must be true or false.` }).optional();

/** PATCH /api/admin/orders/[id] → updateAdminOrder */
export const updateAdminOrderBodySchema = z.looseObject({
  status: field, // string, one of ORDER_STATUSES, else 400 "Invalid order status."
  paymentStatus: field, // string, one of PAYMENT_STATUSES, else 400 "Invalid payment status."
  reason: field, // non-empty string required for cancelled / returned / refunded
  reasonCode: field, // string, cancellation only
  adminNote: field, // string, cancellation only
  cancelDecision: field, // "cancel_only" | "cancel_and_refund"
  refund: field, // object { amount, channel, method, reference, refundDate, reason, idempotencyKey }
  forceCourierOverride: flag("forceCourierOverride"), // true: allow shipped/delivered on a Steadfast API order
  confirmOfflineCollection: flag("confirmOfflineCollection"), // true: allow "paid" on an online order
  notes: field, // string, trimmed to 1,000 characters
});

/** POST /api/admin/orders/[id]/settlement → recordCodSettlement */
export const codSettlementBodySchema = z.looseObject({
  collectedCodAmount: field, // number ≥ 0, else the order's current value
  settledCodAmount: field, // number ≥ 0, else the order's current value
  courierCharge: field, // number ≥ 0, else the order's current value
  settlementNote: field, // string, trimmed to 300 characters
  markSettled: field, // false records collection only
});

/** POST /api/admin/orders/[id]/reopen → reopenCancelledOrder */
export const reopenOrderBodySchema = z.looseObject({
  reason: field, // string of at least 3 characters, else 400 ADMIN_REASON_REQUIRED
});

/** POST /api/admin/orders/[id]/payment/cod-fallback → applyCodFallback */
export const codFallbackBodySchema = z.looseObject({
  customerAgreed: flag("customerAgreed"), // must be true, else 422
  reason: field, // string of at least 5 characters, else 422
});

/** POST /api/admin/orders/[id]/payments/manual → recordManualOrderPayment */
export const manualPaymentBodySchema = z.looseObject({
  action: field, // "refund", anything else records an advance payment
  // A number or a string; Number(amount) > 0, else 400 from the service.
  // Before, true counted as 1 and [500] as 500.
  amount: z
    .union([z.number(), z.string()], { error: "amount must be a number." })
    .optional(),
  method: field, // string: payment channel, or refund method fallback
  reference: field, // string, trimmed to 80 characters
  note: field, // string, trimmed to 240 characters
  refundMethod: field, // string, refund only
  externalReference: field, // string, refund only; this or reference is required
  refundDate: field, // date string, refund only; invalid dates become now
  reason: field, // string: refund reason, or the override reason below
  // true + reference + reason: mark an unpaid ONLINE order fully paid by hand (audited)
  overrideUnpaidOnline: flag("overrideUnpaidOnline"),
  evidenceNote: field, // string, refund only
  adminNote: field, // string, refund only
  idempotencyKey: field, // string, refund only
});

/**
 * Reads a JSON request body for an admin order route.
 * Invalid JSON becomes `{}`, as before. A body that is a JSON object is
 * checked against `schema`; any other JSON value (null, a string, an array)
 * is passed on unchanged so the service answers exactly as it did before.
 */
export async function readAdminOrderBody<T extends z.ZodType>(
  request: Request,
  schema: T
): Promise<z.infer<T>> {
  const raw: unknown = await request.json().catch(() => ({}));
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return raw as z.infer<T>;
  }
  return schema.parse(raw);
}
