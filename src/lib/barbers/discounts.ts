import Decimal from "decimal.js";

/**
 * Discounts in Vender (master spec §11, Dec 2026). A service line charged below
 * the location's list price is a discount: it needs a reason, and a cashier
 * can't go beyond the shop's limit (admins can). The professional's
 * commission is on what was actually charged (spec: "comisión sobre el monto
 * efectivamente cobrado"), so a discount lowers it too. A line charged at or
 * above the list price, or a service with no list price here, isn't a
 * discount.
 */

export type DiscountLine = { listPrice: number | null; priceCharged: number };

export function lineDiscount(l: DiscountLine): { amount: number; rate: number } | null {
  if (l.listPrice == null || l.listPrice <= 0 || l.priceCharged >= l.listPrice) return null;
  const amount = new Decimal(l.listPrice).minus(l.priceCharged);
  return { amount: amount.toNumber(), rate: amount.div(l.listPrice).toNumber() };
}

export type DiscountProblem = "discountReasonRequired" | "discountOverLimit" | null;

export function discountProblem(
  lines: DiscountLine[],
  opts: { reason: string | null | undefined; isAdmin: boolean; maxCashierRate: number }
): DiscountProblem {
  const discounts = lines.map(lineDiscount).filter((d): d is NonNullable<typeof d> => d != null);
  if (discounts.length === 0) return null;
  if (!opts.reason?.trim()) return "discountReasonRequired";
  if (!opts.isAdmin && discounts.some((d) => d.rate > opts.maxCashierRate + 1e-9)) return "discountOverLimit";
  return null;
}

/** Change for the customer when paying cash: received − cash part; null when not enough. */
export function changeDue(received: number, cashPart: number): number | null {
  if (!Number.isFinite(received) || received < cashPart) return null;
  return new Decimal(received).minus(cashPart).toNumber();
}
