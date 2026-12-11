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

// ── Per-product history ("kardex") and physical counts (master spec §10, Dec 2026) ──

export type KardexMovement = { id: string; createdAt: Date; kind: string; quantity: number; note: string | null; createdBy: string };
export type KardexRow = KardexMovement & { balance: number };

/**
 * Movements of one product at one location, oldest first, with the running
 * balance after each. Stock only changes through movements, so the balance
 * starts at 0. `from`/`to` (business dates, inclusive) only filter what's
 * shown: `opening` is the balance before the first shown row.
 */
export function kardex(
  movements: KardexMovement[],
  range: { from?: string | null; to?: string | null; dateOf: (d: Date) => string } = { dateOf: (d) => d.toISOString().slice(0, 10) }
): { opening: number; rows: KardexRow[]; closing: number } {
  const sorted = [...movements].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let milli = 0; // integer thousandths: quantities have 3 decimals
  let opening = 0;
  const rows: KardexRow[] = [];
  for (const m of sorted) {
    const day = range.dateOf(m.createdAt);
    milli += Math.round(m.quantity * 1000);
    if (range.from && day < range.from) {
      opening = milli / 1000;
      continue;
    }
    if (range.to && day > range.to) break;
    rows.push({ ...m, balance: milli / 1000 });
  }
  return { opening, rows, closing: rows.length ? rows[rows.length - 1].balance : opening };
}

export type CountLine = { productId: string; system: number; counted: number | null };

/** Lines of a physical count that differ from the system (counted − system, in thousandths). */
export function countDifferences(lines: CountLine[]): { productId: string; system: number; counted: number; difference: number }[] {
  return lines
    .filter((l): l is CountLine & { counted: number } => l.counted != null && Number.isFinite(l.counted))
    .map((l) => ({ productId: l.productId, system: l.system, counted: l.counted, difference: (Math.round(l.counted * 1000) - Math.round(l.system * 1000)) / 1000 }))
    .filter((d) => d.difference !== 0);
}
