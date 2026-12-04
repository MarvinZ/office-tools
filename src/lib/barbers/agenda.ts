/**
 * The agenda's rules (NOURA Agenda v0.2, Dec 2026), pure and time-zone free:
 * times are minutes from midnight in Costa Rica on a business date.
 *
 *   availability = location open hours + collaborator's hours − appointments − blocks
 *
 * A new or moved appointment must fit entirely (start to start + total
 * duration) in that availability; anything in the way is returned as a
 * conflict so the screen can show what causes it.
 */

import { weekdayOf } from "./panel";

export type Interval = { start: number; end: number };

/** Mon–Sat 9:00–19:00, Sun 10:00–16:00 (spec §3), until the admin changes them. */
export const DEFAULT_HOURS: Record<number, Interval | null> = {
  0: { start: 600, end: 960 },
  1: { start: 540, end: 1140 },
  2: { start: 540, end: 1140 },
  3: { start: 540, end: 1140 },
  4: { start: 540, end: 1140 },
  5: { start: 540, end: 1140 },
  6: { start: 540, end: 1140 },
};

export const SLOT_MINUTES = 15;

export type HoursRow = { weekday: number; openMinute: number | null; closeMinute: number | null };
export type ClosureRow = { dateFrom: string; dateTo: string; openMinute: number | null; closeMinute: number | null };
export type ScheduleRow = {
  locationId: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
  validFrom: string | null;
  validTo: string | null;
};
export type BlockRow = {
  id: string;
  kind: string;
  dateFrom: string;
  dateTo: string | null;
  weekdays: number[] | null;
  startMinute: number | null;
  endMinute: number | null;
  skipDates: string[];
  deletedAt?: Date | string | null;
};
export type AppointmentSpan = { id: string; startMinute: number; endMinute: number; status: string; customerName?: string };

export const APPOINTMENT_STATUSES = ["pending", "confirmed", "arrived", "in_progress", "finished", "charged", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
/** Statuses that hold their time (cancelled and no-show free it). */
export const OCCUPYING: AppointmentStatus[] = ["pending", "confirmed", "arrived", "in_progress", "finished", "charged"];
/** Final statuses: nothing changes after them. */
export const FINAL: AppointmentStatus[] = ["charged", "cancelled", "no_show"];
/** The forward flow; cancel / no-show are possible from any non-final status. */
const NEXT: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending: ["confirmed", "arrived", "cancelled", "no_show"],
  confirmed: ["arrived", "cancelled", "no_show"],
  arrived: ["in_progress", "finished", "cancelled"],
  in_progress: ["finished"],
  finished: [],
  charged: [],
  cancelled: [],
  no_show: [],
};
export function canMoveTo(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return NEXT[from].includes(to);
}
/** Statuses from which "Charge" is offered (spec §8: a finished appointment; arrived/in progress too, so nobody waits for a click). */
export const CHARGEABLE: AppointmentStatus[] = ["arrived", "in_progress", "finished"];

export const BLOCK_KINDS = ["lunch", "break", "leave", "vacation", "meeting", "other"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export function minutesOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 24 && min < 60 && h * 60 + min <= 1440 ? h * 60 + min : null;
}

export function fmtMinute(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Location hours on a date: a closure/special-hours range wins over the weekday. null = closed. */
export function locationHoursOn(date: string, hours: HoursRow[], closures: ClosureRow[]): Interval | null {
  const special = closures.filter((c) => c.dateFrom <= date && date <= c.dateTo).at(-1);
  if (special) return special.openMinute != null && special.closeMinute != null ? { start: special.openMinute, end: special.closeMinute } : null;
  const wd = weekdayOf(date);
  const row = hours.find((h) => h.weekday === wd);
  if (!row) return DEFAULT_HOURS[wd];
  return row.openMinute != null && row.closeMinute != null ? { start: row.openMinute, end: row.closeMinute } : null;
}

/**
 * A collaborator's working intervals at a location on a date. Nobody
 * configured (no rows at all) → null: they follow the location's hours. A
 * temporary schedule (with dates) covering the date replaces the permanent
 * one for those days, including the weekdays it leaves out (days off).
 */
export function workingOn(date: string, locationId: string, rows: ScheduleRow[]): Interval[] | null {
  if (rows.length === 0) return null;
  const wd = weekdayOf(date);
  const covers = (r: ScheduleRow) => (r.validFrom == null || r.validFrom <= date) && (r.validTo == null || date <= r.validTo);
  const temporary = rows.filter((r) => (r.validFrom != null || r.validTo != null) && covers(r));
  const set = temporary.length > 0 ? temporary : rows.filter((r) => r.validFrom == null && r.validTo == null);
  return set
    .filter((r) => r.weekday === wd && r.locationId === locationId && r.endMinute > r.startMinute)
    .map((r) => ({ start: r.startMinute, end: r.endMinute }))
    .sort((a, b) => a.start - b.start);
}

/** The blocks that apply on a date, as intervals (whole-day blocks span 0–1440). */
export function blocksOn(date: string, blocks: BlockRow[]): (Interval & { block: BlockRow })[] {
  const wd = weekdayOf(date);
  return blocks
    .filter(
      (b) =>
        !b.deletedAt &&
        b.dateFrom <= date &&
        (b.dateTo == null || date <= b.dateTo) &&
        (b.weekdays == null || b.weekdays.length === 0 || b.weekdays.includes(wd)) &&
        !b.skipDates.includes(date)
    )
    .map((b) => ({ start: b.startMinute ?? 0, end: b.endMinute ?? 1440, block: b }))
    .sort((a, b) => a.start - b.start);
}

export type Conflict =
  | { kind: "closed" }
  | { kind: "outsideHours"; open: Interval }
  | { kind: "outsideSchedule" }
  | { kind: "block"; id: string; blockKind: string; start: number; end: number }
  | { kind: "appointment"; id: string; start: number; end: number; customerName?: string };

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
const inside = (a: Interval, b: Interval) => b.start <= a.start && a.end <= b.end;

/** Everything that stops [start, end) from being booked. Empty = it fits. */
export function slotConflicts(input: {
  slot: Interval;
  open: Interval | null;
  working: Interval[] | null;
  blocks: (Interval & { block: BlockRow })[];
  appointments: AppointmentSpan[];
  ignoreAppointmentId?: string | null;
}): Conflict[] {
  const { slot, open, working, blocks, appointments } = input;
  const out: Conflict[] = [];
  if (!open) out.push({ kind: "closed" });
  else if (!inside(slot, open)) out.push({ kind: "outsideHours", open });
  if (working && !working.some((w) => inside(slot, w))) out.push({ kind: "outsideSchedule" });
  for (const b of blocks) if (overlaps(slot, b)) out.push({ kind: "block", id: b.block.id, blockKind: b.block.kind, start: b.start, end: b.end });
  for (const a of appointments) {
    if (a.id === input.ignoreAppointmentId || !OCCUPYING.includes(a.status as AppointmentStatus)) continue;
    if (overlaps(slot, { start: a.startMinute, end: a.endMinute })) {
      out.push({ kind: "appointment", id: a.id, start: a.startMinute, end: a.endMinute, customerName: a.customerName });
    }
  }
  return out;
}

/** Free intervals for a collaborator: open ∩ working − blocks − appointments. */
export function freeIntervals(input: {
  open: Interval | null;
  working: Interval[] | null;
  blocks: Interval[];
  appointments: AppointmentSpan[];
}): Interval[] {
  if (!input.open) return [];
  let free: Interval[] = (input.working ?? [input.open])
    .map((w) => ({ start: Math.max(w.start, input.open!.start), end: Math.min(w.end, input.open!.end) }))
    .filter((w) => w.end > w.start);
  const busy = [
    ...input.blocks,
    ...input.appointments.filter((a) => OCCUPYING.includes(a.status as AppointmentStatus)).map((a) => ({ start: a.startMinute, end: a.endMinute })),
  ];
  for (const b of busy) {
    free = free.flatMap((f) => {
      if (!overlaps(f, b)) return [f];
      const parts: Interval[] = [];
      if (b.start > f.start) parts.push({ start: f.start, end: b.start });
      if (b.end < f.end) parts.push({ start: b.end, end: f.end });
      return parts;
    });
  }
  return free;
}

/** Can a block of `minutes` start at `start`? (the whole block must fit in one free interval) */
export function fitsAt(start: number, minutes: number, free: Interval[]): boolean {
  return free.some((f) => f.start <= start && start + minutes <= f.end);
}

export type BookedService = { durationMinutes: number; prepMinutes: number; finishMinutes: number; price: number };

/** Total time the appointment holds = Σ (duration + preparation + finishing). */
export function totalMinutes(services: BookedService[]): number {
  return services.reduce((n, s) => n + s.durationMinutes + s.prepMinutes + s.finishMinutes, 0);
}

export function totalPrice(services: BookedService[]): number {
  return Math.round(services.reduce((n, s) => n + s.price * 100, 0)) / 100;
}

/**
 * Which services a person may bill or book (Brayan, Dec 2026): only the ones
 * an admin assigned them; none assigned = nothing until an admin does.
 */
export function serviceAuthorizationProblem(authorized: readonly string[], serviceIds: readonly string[]): "noServicesAssigned" | "serviceNotAuthorized" | null {
  if (authorized.length === 0) return "noServicesAssigned";
  return serviceIds.every((id) => authorized.includes(id)) ? null : "serviceNotAuthorized";
}
