import { isDateString, todayBusinessDate } from "@/lib/barbers/dates";

/** ?from&to&location → the filter; defaults to this month so far. */
export function parseSalesParams(p: Record<string, string | undefined>, locationIds: string[]) {
  const today = todayBusinessDate();
  const from = isDateString(p.from) ? p.from! : `${today.slice(0, 8)}01`;
  const to = isDateString(p.to) ? p.to! : today;
  const locationId = p.location && locationIds.includes(p.location) ? p.location : null;
  return from <= to ? { from, to, locationId } : { from: to, to: from, locationId };
}
