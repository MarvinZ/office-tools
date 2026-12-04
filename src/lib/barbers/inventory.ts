/** Hand-made stock changes (NOURA inventory, Dec 2026). */

export const ADJUSTMENT_REASONS = ["damaged", "internalUse", "lost", "countCorrection", "expired", "other"] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export type StockChange = {
  kind: "purchase" | "adjustment" | "transfer";
  productId: string;
  locationId: string; // where it comes in (purchase), changes (adjustment) or leaves from (transfer)
  toLocationId?: string | null; // transfer only
  /** Units: > 0, except adjustments, which are signed (− takes out). */
  quantity: number;
  reason?: AdjustmentReason | null; // adjustments
  note?: string | null; // supplier / invoice / details
};

/**
 * What's wrong with a stock change, given what the location has on hand
 * (null = fine). Adjustments and transfers can't leave a location below zero.
 */
export function stockChangeProblem(c: StockChange, onHand: number): { code: "quantityInvalid" | "reasonRequired" | "invalidInput" | "notEnoughStock"; values?: { available: number } } | null {
  if (!Number.isFinite(c.quantity) || c.quantity === 0 || (c.kind !== "adjustment" && c.quantity < 0)) return { code: "quantityInvalid" };
  if (c.kind === "adjustment" && !(ADJUSTMENT_REASONS as readonly string[]).includes(c.reason ?? "")) return { code: "reasonRequired" };
  if (c.kind === "transfer" && (!c.toLocationId || c.toLocationId === c.locationId)) return { code: "invalidInput" };
  const out = c.kind === "transfer" ? -c.quantity : c.kind === "adjustment" ? c.quantity : 0;
  // Integer thousandths: quantities have 3 decimals.
  if (out < 0 && Math.round(onHand * 1000) + Math.round(out * 1000) < 0) return { code: "notEnoughStock", values: { available: onHand } };
  return null;
}
