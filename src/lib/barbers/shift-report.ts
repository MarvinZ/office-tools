import Decimal from "decimal.js";
import { addDays, isOperatingDay, monthRange, weekdayOf } from "./panel";

/**
 * Pure logic behind the daily consolidated closing and the "Reporte
 * consolidado de cierres" (NOURA reconciliation, Dec 2026): which concepts a
 * shift reports, how they add up, the quick date ranges and the warnings for
 * missing or still-open shifts.
 */

/** Concepts per shift, in the order Brayan's daily closing lists them. */
export const SHIFT_CONCEPTS = [
  "totalSales",
  "cash",
  "sinpe",
  "card",
  "other",
  "productsSold",
  "servicesOnCredit",
  "voidedAmount",
  "vales",
  "expenses",
  "otherOutflows",
  "netCash",
  "expectedCash",
  "countedCash",
  "difference",
  "handedOver",
] as const;

export type ShiftConcept = (typeof SHIFT_CONCEPTS)[number];

/** The figures of one shift (null = not known yet, e.g. counted while open). */
export type ShiftFigures = { [K in ShiftConcept]: number | null } & { voidedCount: number };

export type ShiftRow = ShiftFigures & {
  id: string;
  locationId: string;
  businessDate: string;
  shiftNumber: number;
  cashierName: string;
  status: string;
  handedTo: string | null;
};

export function sumFigures(shifts: ShiftFigures[]): Record<ShiftConcept | "voidedCount", number> {
  const out = {} as Record<ShiftConcept | "voidedCount", number>;
  for (const k of [...SHIFT_CONCEPTS, "voidedCount"] as const) {
    out[k] = shifts.reduce((n, s) => n.plus(s[k] ?? 0), new Decimal(0)).toNumber();
  }
  return out;
}

/** Concept rows for a day: one value per shift, then the day's total. */
export function consolidatedRows(shifts: ShiftFigures[]): { key: ShiftConcept; values: (number | null)[]; total: number }[] {
  const total = sumFigures(shifts);
  return SHIFT_CONCEPTS.map((key) => ({ key, values: shifts.map((s) => s[key]), total: total[key] }));
}

/** Cash handed to the admin or deposited: what's available for the bank. */
export function availableForDeposit(shifts: Pick<ShiftRow, "handedOver" | "handedTo" | "status">[]): number {
  return shifts
    .filter((s) => s.status === "closed" && (s.handedTo === "admin" || s.handedTo === "deposit"))
    .reduce((n, s) => n.plus(s.handedOver ?? 0), new Decimal(0))
    .toNumber();
}

export type CashierTotals = { cashierName: string; shifts: number } & Record<ShiftConcept | "voidedCount", number>;

/** Totals per cashier, by name (case and spacing ignored), largest sales first. */
export function totalsByCashier(shifts: ShiftRow[]): CashierTotals[] {
  const groups = new Map<string, ShiftRow[]>();
  for (const s of shifts) {
    const key = s.cashierName.trim().toLowerCase().replace(/\s+/g, " ");
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()]
    .map((list) => ({ cashierName: list[0].cashierName.trim(), shifts: list.length, ...sumFigures(list) }))
    .sort((a, b) => b.totalSales - a.totalSales || a.cashierName.localeCompare(b.cashierName));
}

export type RangePreset = "today" | "yesterday" | "week" | "month" | "firstHalf" | "secondHalf";
export const RANGE_PRESETS: RangePreset[] = ["today", "yesterday", "week", "month", "firstHalf", "secondHalf"];

/** Quick ranges, relative to `today` (weeks start on Monday). */
export function presetRange(preset: RangePreset, today: string): { from: string; to: string } {
  const month = today.slice(0, 7);
  const { from: monthFrom, to: monthTo } = monthRange(month);
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const d = addDays(today, -1);
      return { from: d, to: d };
    }
    case "week":
      return { from: addDays(today, -((weekdayOf(today) + 6) % 7)), to: today };
    case "month":
      return { from: monthFrom, to: monthTo };
    case "firstHalf":
      return { from: monthFrom, to: `${month}-15` };
    case "secondHalf":
      return { from: `${month}-16`, to: monthTo };
  }
}

export type ShiftWarning =
  | { kind: "missing"; date: string; locationId: string }
  | { kind: "open"; date: string; locationId: string; shiftNumber: number; cashierName: string };

/**
 * Operating days up to `today` where a location has no shift at all, and
 * shifts still open from an earlier day ("cierre pendiente").
 */
export function shiftWarnings(input: {
  from: string;
  to: string;
  today: string;
  locationIds: string[];
  closedWeekdays: number[];
  shifts: Pick<ShiftRow, "locationId" | "businessDate" | "status" | "shiftNumber" | "cashierName">[];
}): ShiftWarning[] {
  const out: ShiftWarning[] = [];
  const had = new Set(input.shifts.map((s) => `${s.locationId}|${s.businessDate}`));
  const last = input.to < input.today ? input.to : addDays(input.today, -1); // today may still open later
  for (let d = input.from; d <= last; d = addDays(d, 1)) {
    if (!isOperatingDay(d, input.closedWeekdays)) continue;
    for (const loc of input.locationIds) if (!had.has(`${loc}|${d}`)) out.push({ kind: "missing", date: d, locationId: loc });
  }
  for (const s of input.shifts) {
    if (s.status === "open" && s.businessDate < input.today) {
      out.push({ kind: "open", date: s.businessDate, locationId: s.locationId, shiftNumber: s.shiftNumber, cashierName: s.cashierName });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ── Report filters (closings report page + Excel route) ─────────────────────

export type MethodFilter = "cash" | "card" | "sinpe" | "other" | "servicesOnCredit";
export const METHOD_FILTERS: MethodFilter[] = ["cash", "card", "sinpe", "other", "servicesOnCredit"];
export type StatusFilter = "open" | "closed" | "withDifference";
export const STATUS_FILTERS: StatusFilter[] = ["open", "closed", "withDifference"];

export type ReportFilters = {
  preset: RangePreset | null;
  from: string;
  to: string;
  locationId: string | null;
  cashier: string | null;
  shiftNumber: number | null;
  method: MethodFilter | null;
  status: StatusFilter | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reads the query string; invalid or missing values fall back to "this fortnight half". */
export function parseReportFilters(p: Record<string, string | undefined>, today: string): ReportFilters {
  const customFrom = p.from && DATE.test(p.from) ? p.from : null;
  const customTo = p.to && DATE.test(p.to) ? p.to : null;
  let preset = RANGE_PRESETS.includes(p.preset as RangePreset) ? (p.preset as RangePreset) : null;
  if (!preset && !(customFrom && customTo)) preset = Number(today.slice(8)) <= 15 ? "firstHalf" : "secondHalf";
  let { from, to } = preset ? presetRange(preset, today) : { from: customFrom!, to: customTo! };
  if (to < from) [from, to] = [to, from];
  const shiftNumber = Number(p.shift);
  return {
    preset,
    from,
    to,
    locationId: p.locationId || null,
    cashier: p.cashier?.trim() || null,
    shiftNumber: Number.isInteger(shiftNumber) && shiftNumber > 0 ? shiftNumber : null,
    method: METHOD_FILTERS.includes(p.method as MethodFilter) ? (p.method as MethodFilter) : null,
    status: STATUS_FILTERS.includes(p.status as StatusFilter) ? (p.status as StatusFilter) : null,
  };
}

/** Applies cashier / shift / method / status filters (dates and location are applied by the query). */
export function filterShifts<T extends ShiftRow>(shifts: T[], f: Pick<ReportFilters, "cashier" | "shiftNumber" | "method" | "status">): T[] {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return shifts.filter(
    (s) =>
      (!f.cashier || norm(s.cashierName) === norm(f.cashier)) &&
      (!f.shiftNumber || s.shiftNumber === f.shiftNumber) &&
      (!f.method || (s[f.method] ?? 0) !== 0) &&
      (!f.status ||
        (f.status === "withDifference" ? s.status === "closed" && (s.difference ?? 0) !== 0 : s.status === f.status))
  );
}

/** Report filters back to a query string (for links: Excel, drill-downs). */
export function filtersQuery(f: ReportFilters): string {
  const q = new URLSearchParams();
  if (f.preset) q.set("preset", f.preset);
  else {
    q.set("from", f.from);
    q.set("to", f.to);
  }
  if (f.locationId) q.set("locationId", f.locationId);
  if (f.cashier) q.set("cashier", f.cashier);
  if (f.shiftNumber) q.set("shift", String(f.shiftNumber));
  if (f.method) q.set("method", f.method);
  if (f.status) q.set("status", f.status);
  return q.toString();
}
