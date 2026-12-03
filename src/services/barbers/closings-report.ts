import { canUseLocation, type MyBarbersRole } from "./roles";
import { listShiftSummaries, type ShiftSummary } from "./cash-register";
import { getPanelConfig } from "./panel";
import { todayBusinessDate } from "@/lib/barbers/dates";
import {
  availableForDeposit,
  filterShifts,
  shiftWarnings,
  sumFigures,
  totalsByCashier,
  type ReportFilters,
} from "@/lib/barbers/shift-report";

/**
 * "Reporte consolidado de cierres" (NOURA reconciliation, Dec 2026): every
 * register shift in a range, filtered, with totals per cashier, cash available
 * for deposit and warnings for missing or still-open shifts. Only the
 * locations the person may use.
 */
export async function getClosingsReport(me: Pick<MyBarbersRole, "tenant" | "locationIds">, f: ReportFilters) {
  const today = todayBusinessDate();
  const config = await getPanelConfig(me.tenant.id);
  const locations = config.locations.filter((l) => canUseLocation(me, l.id));
  const scope = f.locationId && locations.some((l) => l.id === f.locationId) ? [f.locationId] : locations.map((l) => l.id);
  const all = await listShiftSummaries(me.tenant.id, { from: f.from, to: f.to, locationIds: scope });
  const shifts = filterShifts(all, f);
  return {
    today,
    locations,
    shifts,
    cashiers: [...new Set(all.map((s) => s.cashierName.trim()))].sort((a, b) => a.localeCompare(b)),
    totals: sumFigures(shifts),
    byCashier: totalsByCashier(shifts),
    availableForDeposit: availableForDeposit(shifts),
    warnings: shiftWarnings({ from: f.from, to: f.to, today, locationIds: scope, closedWeekdays: config.closedWeekdays, shifts: all }),
  };
}

export type ClosingsReport = Awaited<ReturnType<typeof getClosingsReport>>;

/** One day at one location: its shifts in order (daily consolidated closing). */
export async function getDayClosing(tenantId: string, locationId: string, date: string): Promise<ShiftSummary[]> {
  return listShiftSummaries(tenantId, { from: date, to: date, locationIds: [locationId] });
}
