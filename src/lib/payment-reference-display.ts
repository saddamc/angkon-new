/**
 * Which payment IDs an invoice shows (client-safe: used by emails, the PDF and My Account).
 *
 * Customer: Bank Txn ID only, because it matches the customer's bKash / card SMS.
 * If the gateway sent no Bank Txn ID, Payment Ref (Trx ID) is shown instead, so a
 * paid invoice always carries one payment reference.
 * Admin: every ID (Payment Ref, Validation ID, Bank Txn ID) for SSLCOMMERZ support.
 */
export type InvoiceAudience = "customer" | "admin";

export interface PaymentReferenceSource {
  tranId?: string | null;
  valId?: string | null;
  bankTranId?: string | null;
}

export interface PaymentReferenceLine {
  label: string;
  value: string;
}

export function paymentReferenceLines(
  payment: PaymentReferenceSource | null | undefined,
  audience: InvoiceAudience = "customer"
): PaymentReferenceLine[] {
  if (!payment) return [];
  const tranId = String(payment.tranId || "").trim();
  const valId = String(payment.valId || "").trim();
  const bankTranId = String(payment.bankTranId || "").trim();

  if (audience === "admin") {
    const lines: PaymentReferenceLine[] = [];
    if (tranId) lines.push({ label: "Payment Ref (Trx ID)", value: tranId });
    if (valId) lines.push({ label: "Validation ID", value: valId });
    if (bankTranId) lines.push({ label: "Bank Txn ID", value: bankTranId });
    return lines;
  }

  if (bankTranId) return [{ label: "Bank Txn ID", value: bankTranId }];
  if (tranId) return [{ label: "Payment Ref (Trx ID)", value: tranId }];
  return [];
}
