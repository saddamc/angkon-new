/**
 * Generates a globally unique transaction ID (SSLCOMMERZ `tran_id`) per payment attempt.
 *
 * Format: `<orderNumber>-P<attempt>`, e.g. `ANG-261211-0002-P1`, then `-P2` on a retry.
 * The suffix keeps a payment attempt easy to tell apart from the order number, and
 * SSLCOMMERZ never rejects a retry with "Duplicate tran_id".
 *
 * Older payments used the plain order number for attempt 1 and `-A2`, `-A3` for retries.
 * Those IDs are still stored and must keep working: see `extractOrderNumberFromTranId`.
 */
export function generateTranId(orderNumber: string, attemptNumber: number = 1): string {
  const cleanOrderNumber = String(orderNumber || "").trim();
  const attempt = Math.max(1, Math.floor(attemptNumber) || 1);
  return `${cleanOrderNumber}-P${attempt}`;
}

/**
 * Extracts the base orderNumber from a transaction ID.
 * Accepts the current format and both older formats:
 *   "ANG-261211-0002-P2" -> "ANG-261211-0002"
 *   "ANG-261120-0001-A2" -> "ANG-261120-0001"  (older retry format)
 *   "ANG-261120-0001"    -> "ANG-261120-0001"  (older first attempt)
 */
export function extractOrderNumberFromTranId(tranId: string): string {
  const clean = String(tranId || "").trim();
  const match = clean.match(/^(.*?)(-[AP]\d+)?$/);
  return match && match[1] ? match[1] : clean;
}
