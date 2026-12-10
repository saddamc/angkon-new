/** Client-safe helper: customer-facing stock text for product pages. */

export const DEFAULT_MAX_QTY = 99;

export interface StockInfo {
  inStock: boolean;
  /** Most units a customer can order: stock count when tracked, otherwise 99 */
  maxQty: number;
  /** "In Stock" or "Out of Stock" */
  label: string;
  /** Label plus quantity when known, e.g. "In Stock (12 available)" */
  detail: string;
}

export function getStockInfo(product: {
  stock_status?: string;
  stock_quantity?: number | null;
}): StockInfo {
  const inStock = product.stock_status === "instock";
  const label = inStock ? "In Stock" : "Out of Stock";
  const qty = product.stock_quantity;
  const hasQty = typeof qty === "number" && Number.isFinite(qty) && qty > 0;
  return {
    inStock,
    maxQty: hasQty ? Math.min(DEFAULT_MAX_QTY, Math.floor(qty)) : DEFAULT_MAX_QTY,
    label,
    detail: inStock && hasQty ? `${label} (${Math.floor(qty)} available)` : label,
  };
}
