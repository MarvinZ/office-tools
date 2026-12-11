import { and, asc, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { db } from "@/db";
import {
  barberAgendaBlocks,
  barberAppointments,
  barberAppointmentServices,
  barberAuthorizedServices,
  barbers,
  barberLocationClosures,
  barberLocationHours,
  barberSchedules,
  locationServices,
  services,
} from "@/db/schema";
import {
  BLOCK_KINDS,
  blocksOn,
  canMoveTo,
  FINAL,
  locationHoursOn,
  slotConflicts,
  totalMinutes,
  totalPrice,
  workingOn,
  type AppointmentStatus,
  type BlockKind,
  type BlockRow,
  type Conflict,
  type Interval,
  serviceAuthorizationProblem,
} from "@/lib/barbers/agenda";
import { isDateString } from "@/lib/barbers/dates";
import { BarbersError } from "@/lib/barbers/errors";
import type { BarbersRole } from "@/lib/barbers/permissions";
import { listBarbersAtLocation } from "./barbers";

/**
 * The agenda (NOURA Agenda v0.2, Dec 2026): opening hours, schedules,
 * appointments and blocks per location and day. The rules are pure in
 * lib/barbers/agenda.ts; this loads the facts and writes. Nothing here is
 * physically deleted: cancelled appointments and removed blocks stay.
 */

export type AgendaService = {
  id: string;
  name: string;
  category: string | null;
  durationMinutes: number;
  prepMinutes: number;
  finishMinutes: number;
  price: number; // at this location (0 when not priced)
};

export type AgendaAppointment = {
  id: string;
  barberId: string;
  clientId: string | null;
  customerName: string;
  customerPhone: string | null;
  businessDate: string;
  startMinute: number;
  endMinute: number;
  status: AppointmentStatus;
  estimatedPrice: number;
  notes: string | null;
  origin: string | null;
  statusReason: string | null;
  overlapReason: string | null;
  ticketId: string | null;
  services: { serviceId: string; serviceName: string; durationMinutes: number; prepMinutes: number; finishMinutes: number; price: number }[];
};

export type AgendaBlock = Interval & { id: string; kind: string; reason: string | null; recurring: boolean };

export type AgendaColumn = {
  barberId: string;
  name: string;
  specialty: string | null;
  photoUrl: string | null;
  /** null = follows the location's hours (no schedule configured). */
  working: Interval[] | null;
  blocks: AgendaBlock[];
  appointments: AgendaAppointment[];
  /** Services this person may perform (ids); empty = none until an admin assigns them. */
  authorized: string[];
  /** Still assigned to this location (false: only shown for their existing bookings). */
  assigned: boolean;
};

export type AgendaDay = {
  date: string;
  locationId: string;
  open: Interval | null;
  columns: AgendaColumn[];
  services: AgendaService[];
};

async function locationConfig(tenantId: string, locationId: string) {
  const [hours, closures] = await Promise.all([
    db.select().from(barberLocationHours).where(and(eq(barberLocationHours.tenantId, tenantId), eq(barberLocationHours.locationId, locationId))),
    db
      .select()
      .from(barberLocationClosures)
      .where(and(eq(barberLocationClosures.tenantId, tenantId), eq(barberLocationClosures.locationId, locationId)))
      .orderBy(asc(barberLocationClosures.createdAt)),
  ]);
  return { hours, closures };
}

export async function listAgendaServices(tenantId: string, locationId: string): Promise<AgendaService[]> {
  const [rows, prices] = await Promise.all([
    db.select().from(services).where(and(eq(services.tenantId, tenantId), eq(services.status, "active"))).orderBy(services.name),
    db.select().from(locationServices).where(and(eq(locationServices.tenantId, tenantId), eq(locationServices.locationId, locationId))),
  ]);
  const price = new Map(prices.map((p) => [p.serviceId, Number(p.price)]));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    durationMinutes: s.durationMinutes,
    prepMinutes: s.prepMinutes,
    finishMinutes: s.finishMinutes,
    price: price.get(s.id) ?? 0,
  }));
}

function toBlockRow(b: typeof barberAgendaBlocks.$inferSelect): BlockRow {
  return { ...b, skipDates: b.skipDates ?? [] };
}

async function loadAppointments(tenantId: string, where: ReturnType<typeof and>): Promise<AgendaAppointment[]> {
  const rows = await db.select().from(barberAppointments).where(and(eq(barberAppointments.tenantId, tenantId), where)).orderBy(barberAppointments.startMinute);
  if (rows.length === 0) return [];
  const lines = await db
    .select()
    .from(barberAppointmentServices)
    .where(and(eq(barberAppointmentServices.tenantId, tenantId), inArray(barberAppointmentServices.appointmentId, rows.map((r) => r.id))))
    .orderBy(barberAppointmentServices.position);
  return rows.map((a) => ({
    id: a.id,
    barberId: a.barberId,
    clientId: a.clientId,
    customerName: a.customerName,
    customerPhone: a.customerPhone,
    businessDate: a.businessDate,
    startMinute: a.startMinute,
    endMinute: a.endMinute,
    status: a.status as AppointmentStatus,
    estimatedPrice: Number(a.estimatedPrice),
    notes: a.notes,
    origin: a.origin,
    statusReason: a.statusReason,
    overlapReason: a.overlapReason,
    ticketId: a.ticketId,
    services: lines
      .filter((l) => l.appointmentId === a.id)
      .map((l) => ({ serviceId: l.serviceId, serviceName: l.serviceName, durationMinutes: l.durationMinutes, prepMinutes: l.prepMinutes, finishMinutes: l.finishMinutes, price: Number(l.price) })),
  }));
}

/** Everything the day view needs for one location. */
export async function getAgendaDay(tenantId: string, locationId: string, date: string): Promise<AgendaDay> {
  const people = await listBarbersAtLocation(tenantId, locationId);
  const ids = people.map((p) => p.id);
  const [{ hours, closures }, schedules, blocks, appointments, authorized, catalog] = await Promise.all([
    locationConfig(tenantId, locationId),
    ids.length ? db.select().from(barberSchedules).where(and(eq(barberSchedules.tenantId, tenantId), inArray(barberSchedules.barberId, ids))) : [],
    ids.length
      ? db
          .select()
          .from(barberAgendaBlocks)
          .where(
            and(
              eq(barberAgendaBlocks.tenantId, tenantId),
              eq(barberAgendaBlocks.locationId, locationId),
              isNull(barberAgendaBlocks.deletedAt),
              lte(barberAgendaBlocks.dateFrom, date),
              or(isNull(barberAgendaBlocks.dateTo), gte(barberAgendaBlocks.dateTo, date))
            )
          )
      : [],
    loadAppointments(tenantId, and(eq(barberAppointments.locationId, locationId), eq(barberAppointments.businessDate, date))),
    ids.length ? db.select().from(barberAuthorizedServices).where(and(eq(barberAuthorizedServices.tenantId, tenantId), inArray(barberAuthorizedServices.barberId, ids))) : [],
    listAgendaServices(tenantId, locationId),
  ]);
  const open = locationHoursOn(date, hours, closures);
  // People with appointments here who are no longer assigned still show (their bookings can't vanish).
  const extra = [...new Set(appointments.map((a) => a.barberId))].filter((id) => !ids.includes(id));
  const columns: AgendaColumn[] = people.map((p) => {
    const mine = schedules.filter((s) => s.barberId === p.id);
    const list = authorized.filter((a) => a.barberId === p.id).map((a) => a.serviceId);
    return {
      barberId: p.id,
      name: `${p.firstName} ${p.lastName}`.trim(),
      specialty: p.specialty,
      photoUrl: p.photoUrl,
      working: workingOn(date, locationId, mine),
      blocks: blocksOn(date, blocks.filter((b) => b.barberId === p.id).map(toBlockRow)).map((b) => ({
        id: b.block.id,
        kind: b.block.kind,
        reason: (b.block as BlockRow & { reason?: string | null }).reason ?? null,
        recurring: !!(b.block.weekdays && b.block.weekdays.length) || b.block.dateTo !== b.block.dateFrom,
        start: b.start,
        end: b.end,
      })),
      appointments: appointments.filter((a) => a.barberId === p.id),
      authorized: list,
      assigned: true,
    };
  });
  if (extra.length) {
    const others = await db.select({ id: barbers.id, firstName: barbers.firstName, lastName: barbers.lastName, photoUrl: barbers.photoUrl }).from(barbers).where(and(eq(barbers.tenantId, tenantId), inArray(barbers.id, extra)));
    for (const o of others) {
      columns.push({
        barberId: o.id,
        name: `${o.firstName} ${o.lastName}`.trim(),
        specialty: null,
        photoUrl: o.photoUrl,
        working: [],
        blocks: [],
        appointments: appointments.filter((a) => a.barberId === o.id),
        authorized: [],
        assigned: false,
      });
    }
  }
  return { date, locationId, open, columns, services: catalog };
}

/**
 * Panel figures: today's bookings, the next one still to come, and the month's
 * bookings, upcoming ones included (cancelled and no-shows left out). All
 * locations when locationId is null. nextMonthFrom is exclusive.
 */
export async function getAgendaSummary(tenantId: string, opts: { today: string; monthFrom: string; nextMonthFrom: string; nowMinute: number; locationId: string | null }) {
  const loc = opts.locationId ? eq(barberAppointments.locationId, opts.locationId) : undefined;
  const rows = await db
    .select({
      id: barberAppointments.id,
      businessDate: barberAppointments.businessDate,
      startMinute: barberAppointments.startMinute,
      status: barberAppointments.status,
      customerName: barberAppointments.customerName,
      locationId: barberAppointments.locationId,
      barberFirst: barbers.firstName,
      barberLast: barbers.lastName,
    })
    .from(barberAppointments)
    .innerJoin(barbers, and(eq(barbers.id, barberAppointments.barberId), eq(barbers.tenantId, tenantId)))
    .where(and(eq(barberAppointments.tenantId, tenantId), loc, gte(barberAppointments.businessDate, opts.monthFrom), lt(barberAppointments.businessDate, opts.nextMonthFrom)))
    .orderBy(asc(barberAppointments.startMinute));
  const booked = rows.filter((r) => r.status !== "cancelled" && r.status !== "no_show");
  const today = booked.filter((r) => r.businessDate === opts.today);
  const n = today.find((r) => r.startMinute >= opts.nowMinute && !FINAL.includes(r.status as AppointmentStatus));
  const next = n ? { startMinute: n.startMinute, customerName: n.customerName, locationId: n.locationId, barberName: `${n.barberFirst} ${n.barberLast}`.trim() } : null;
  return { todayCount: today.length, monthCount: booked.length, next };
}

/** Appointments in a date range at a location (week and month views). */
export async function listAppointmentsBetween(tenantId: string, locationId: string, from: string, to: string) {
  return loadAppointments(tenantId, and(eq(barberAppointments.locationId, locationId), gte(barberAppointments.businessDate, from), lte(barberAppointments.businessDate, to)));
}

// ── Booking ──────────────────────────────────────────────────────────────────

export type AppointmentInput = {
  locationId: string;
  barberId: string;
  date: string;
  startMinute: number;
  serviceIds: string[];
  clientId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  notes?: string | null;
  origin?: string | null;
  /** Admins only: book over a conflict, with the reason (audited). */
  overlapReason?: string | null;
};

type Actor = { userId: string; role: BarbersRole };

/** Validate an appointment against the day; returns the rows to write or the conflicts in the way. */
async function prepareAppointment(tenantId: string, actor: Actor, input: AppointmentInput, ignoreId: string | null) {
  if (!isDateString(input.date)) throw new BarbersError("invalidDate");
  if (!Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute >= 1440) throw new BarbersError("invalidTime");
  if (input.serviceIds.length === 0) throw new BarbersError("chooseServices");
  const name = input.customerName.trim();
  if (!name) throw new BarbersError("clientNameRequired");

  const day = await getAgendaDay(tenantId, input.locationId, input.date);
  const column = day.columns.find((c) => c.barberId === input.barberId);
  if (!column || !column.assigned) throw new BarbersError("barberNotAtLocation");
  const byId = new Map(day.services.map((s) => [s.id, s]));
  const chosen = input.serviceIds.map((id) => byId.get(id));
  if (chosen.some((s) => !s)) throw new BarbersError("notFound");
  const notAllowed = serviceAuthorizationProblem(column.authorized, input.serviceIds);
  if (notAllowed) throw new BarbersError(notAllowed);
  const lines = chosen as AgendaService[];
  const minutes = totalMinutes(lines);
  const slot = { start: input.startMinute, end: Math.min(1440, input.startMinute + minutes) };

  const conflicts = slotConflicts({
    slot,
    open: day.open,
    working: column.working,
    blocks: column.blocks.map((b) => ({ start: b.start, end: b.end, block: { id: b.id, kind: b.kind, dateFrom: input.date, dateTo: input.date, weekdays: null, startMinute: b.start, endMinute: b.end, skipDates: [] } })),
    appointments: column.appointments.map((a) => ({ ...a })),
    ignoreAppointmentId: ignoreId,
  });
  const overlapReason = input.overlapReason?.trim() || null;
  if (conflicts.length > 0 && overlapReason && actor.role !== "admin") throw new BarbersError("overlapAdminOnly");
  return { lines, slot, conflicts, overlapReason, name, price: totalPrice(lines) };
}

export type BookingResult = { ok: true; id: string } | { ok: false; conflicts: Conflict[] };

export async function bookAppointment(tenantId: string, actor: Actor, input: AppointmentInput): Promise<BookingResult> {
  const p = await prepareAppointment(tenantId, actor, input, null);
  if (p.conflicts.length > 0 && !p.overlapReason) return { ok: false, conflicts: p.conflicts };
  const id = crypto.randomUUID();
  await db.batch([
    db.insert(barberAppointments).values({
      id,
      tenantId,
      locationId: input.locationId,
      barberId: input.barberId,
      clientId: input.clientId ?? null,
      customerName: p.name,
      customerPhone: input.customerPhone?.trim() || null,
      businessDate: input.date,
      startMinute: p.slot.start,
      endMinute: p.slot.end,
      status: "pending",
      estimatedPrice: p.price.toFixed(2),
      notes: input.notes?.trim() || null,
      origin: input.origin?.trim() || null,
      overlapReason: p.conflicts.length ? p.overlapReason : null,
      overlapBy: p.conflicts.length ? actor.userId : null,
      createdBy: actor.userId,
    }),
    db.insert(barberAppointmentServices).values(serviceRows(tenantId, id, p.lines)),
  ]);
  return { ok: true, id };
}

function serviceRows(tenantId: string, appointmentId: string, lines: AgendaService[]) {
  return lines.map((s, i) => ({
    id: crypto.randomUUID(),
    tenantId,
    appointmentId,
    serviceId: s.id,
    serviceName: s.name,
    durationMinutes: s.durationMinutes,
    prepMinutes: s.prepMinutes,
    finishMinutes: s.finishMinutes,
    price: s.price.toFixed(2),
    position: i,
  }));
}

export async function getAppointment(tenantId: string, id: string): Promise<(AgendaAppointment & { locationId: string }) | null> {
  const [row] = await loadAppointments(tenantId, eq(barberAppointments.id, id));
  if (!row) return null;
  const [{ locationId }] = await db
    .select({ locationId: barberAppointments.locationId })
    .from(barberAppointments)
    .where(and(eq(barberAppointments.tenantId, tenantId), eq(barberAppointments.id, id)));
  return { ...row, locationId };
}

/** Move / change an appointment (date, time, person, services, client data). Returns before/after for the history. */
export async function rescheduleAppointment(tenantId: string, actor: Actor, id: string, input: AppointmentInput) {
  const before = await getAppointment(tenantId, id);
  if (!before) throw new BarbersError("notFound");
  if ((FINAL as string[]).includes(before.status)) throw new BarbersError("appointmentFinal");
  if (before.locationId !== input.locationId) throw new BarbersError("invalidInput");
  const p = await prepareAppointment(tenantId, actor, input, id);
  if (p.conflicts.length > 0 && !p.overlapReason) return { result: { ok: false, conflicts: p.conflicts } as BookingResult, before };
  await db.batch([
    db
      .update(barberAppointments)
      .set({
        barberId: input.barberId,
        clientId: input.clientId ?? null,
        customerName: p.name,
        customerPhone: input.customerPhone?.trim() || null,
        businessDate: input.date,
        startMinute: p.slot.start,
        endMinute: p.slot.end,
        estimatedPrice: p.price.toFixed(2),
        notes: input.notes?.trim() || null,
        origin: input.origin?.trim() || null,
        overlapReason: p.conflicts.length ? p.overlapReason : null,
        overlapBy: p.conflicts.length ? actor.userId : null,
        updatedBy: actor.userId,
        updatedAt: new Date(),
      })
      .where(and(eq(barberAppointments.tenantId, tenantId), eq(barberAppointments.id, id))),
    db.delete(barberAppointmentServices).where(and(eq(barberAppointmentServices.tenantId, tenantId), eq(barberAppointmentServices.appointmentId, id))),
    db.insert(barberAppointmentServices).values(serviceRows(tenantId, id, p.lines)),
  ]);
  return { result: { ok: true, id } as BookingResult, before };
}

/** pending → confirmed → arrived → in progress → finished; cancel (reason) / no-show. Charged only through a sale. */
export async function setAppointmentStatus(tenantId: string, userId: string, id: string, to: AppointmentStatus, reason?: string | null) {
  const before = await getAppointment(tenantId, id);
  if (!before) throw new BarbersError("notFound");
  if (to === "charged" || !canMoveTo(before.status, to)) throw new BarbersError("statusChangeInvalid");
  if (to === "cancelled" && !reason?.trim()) throw new BarbersError("reasonRequired");
  await db
    .update(barberAppointments)
    .set({ status: to, statusReason: reason?.trim() || null, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(barberAppointments.tenantId, tenantId), eq(barberAppointments.id, id)));
  return before;
}

// ── Blocks ───────────────────────────────────────────────────────────────────

export type BlockInput = {
  locationId: string;
  barberId: string;
  kind: BlockKind;
  dateFrom: string;
  dateTo?: string | null; // null = open-ended (repeating); same as dateFrom = one day
  weekdays?: number[] | null;
  startMinute?: number | null; // null = whole day
  endMinute?: number | null;
  reason?: string | null;
};

export async function createBlock(tenantId: string, actor: Actor, input: BlockInput) {
  if (!(BLOCK_KINDS as readonly string[]).includes(input.kind)) throw new BarbersError("invalidInput");
  if (input.kind === "lunch" && actor.role !== "admin") throw new BarbersError("lunchAdminOnly");
  if (!isDateString(input.dateFrom) || (input.dateTo != null && (!isDateString(input.dateTo) || input.dateTo < input.dateFrom))) throw new BarbersError("invalidDate");
  const timed = input.startMinute != null || input.endMinute != null;
  if (timed && !(input.startMinute != null && input.endMinute != null && input.startMinute >= 0 && input.endMinute <= 1440 && input.endMinute > input.startMinute)) {
    throw new BarbersError("invalidTime");
  }
  if (input.kind === "other" && !input.reason?.trim()) throw new BarbersError("reasonRequired");
  if (!(await listBarbersAtLocation(tenantId, input.locationId)).some((b) => b.id === input.barberId)) throw new BarbersError("barberNotAtLocation");
  const weekdays = input.weekdays?.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) ?? null;
  const [row] = await db
    .insert(barberAgendaBlocks)
    .values({
      id: crypto.randomUUID(),
      tenantId,
      locationId: input.locationId,
      barberId: input.barberId,
      kind: input.kind,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo === undefined ? input.dateFrom : input.dateTo,
      weekdays: weekdays && weekdays.length ? weekdays : null,
      startMinute: timed ? input.startMinute! : null,
      endMinute: timed ? input.endMinute! : null,
      reason: input.reason?.trim() || null,
      createdBy: actor.userId,
    })
    .returning();
  return row;
}

export async function getBlock(tenantId: string, id: string) {
  const [row] = await db.select().from(barberAgendaBlocks).where(and(eq(barberAgendaBlocks.tenantId, tenantId), eq(barberAgendaBlocks.id, id))).limit(1);
  return row ?? null;
}

/**
 * Remove a block (reason required), or only one date of a repeating one.
 * Lunch blocks: admins only (spec §6). Kept with who/when/why, never deleted.
 */
export async function removeBlock(tenantId: string, actor: Actor, id: string, reason: string, onlyDate?: string | null) {
  const block = await getBlock(tenantId, id);
  if (!block || block.deletedAt) throw new BarbersError("notFound");
  if (block.kind === "lunch" && actor.role !== "admin") throw new BarbersError("lunchAdminOnly");
  if (!reason.trim()) throw new BarbersError("reasonRequired");
  const repeating = block.dateTo !== block.dateFrom;
  if (onlyDate && repeating) {
    if (!isDateString(onlyDate)) throw new BarbersError("invalidDate");
    await db
      .update(barberAgendaBlocks)
      .set({ skipDates: [...new Set([...(block.skipDates ?? []), onlyDate])], updatedBy: actor.userId, updatedAt: new Date() })
      .where(and(eq(barberAgendaBlocks.tenantId, tenantId), eq(barberAgendaBlocks.id, id)));
  } else {
    await db
      .update(barberAgendaBlocks)
      .set({ deletedAt: new Date(), deletedBy: actor.userId, deleteReason: reason.trim() })
      .where(and(eq(barberAgendaBlocks.tenantId, tenantId), eq(barberAgendaBlocks.id, id)));
  }
  return block;
}

// ── Configuration (admins) ───────────────────────────────────────────────────

export async function getAgendaSettings(tenantId: string, locationId: string) {
  const people = await listBarbersAtLocation(tenantId, locationId);
  const ids = people.map((p) => p.id);
  const [{ hours, closures }, schedules, authorized, catalog] = await Promise.all([
    locationConfig(tenantId, locationId),
    ids.length ? db.select().from(barberSchedules).where(and(eq(barberSchedules.tenantId, tenantId), inArray(barberSchedules.barberId, ids))).orderBy(barberSchedules.weekday, barberSchedules.startMinute) : [],
    ids.length ? db.select().from(barberAuthorizedServices).where(and(eq(barberAuthorizedServices.tenantId, tenantId), inArray(barberAuthorizedServices.barberId, ids))) : [],
    listAgendaServices(tenantId, locationId),
  ]);
  return { people, hours, closures, schedules, authorized, services: catalog };
}

/** Opening hours per weekday (null = closed that day). */
export async function setLocationHours(tenantId: string, locationId: string, rows: { weekday: number; open: number | null; close: number | null }[]) {
  for (const r of rows) {
    if (r.weekday < 0 || r.weekday > 6) throw new BarbersError("invalidInput");
    if ((r.open == null) !== (r.close == null) || (r.open != null && (r.open < 0 || r.close! > 1440 || r.close! <= r.open))) throw new BarbersError("invalidTime");
  }
  await db.batch([
    db.delete(barberLocationHours).where(and(eq(barberLocationHours.tenantId, tenantId), eq(barberLocationHours.locationId, locationId))),
    db.insert(barberLocationHours).values(rows.map((r) => ({ tenantId, locationId, weekday: r.weekday, openMinute: r.open, closeMinute: r.close }))),
  ]);
}

export async function addClosure(tenantId: string, userId: string, input: { locationId: string; dateFrom: string; dateTo: string; open: number | null; close: number | null; note?: string | null }) {
  if (!isDateString(input.dateFrom) || !isDateString(input.dateTo) || input.dateTo < input.dateFrom) throw new BarbersError("invalidDate");
  if ((input.open == null) !== (input.close == null) || (input.open != null && input.close! <= input.open)) throw new BarbersError("invalidTime");
  await db.insert(barberLocationClosures).values({
    id: crypto.randomUUID(),
    tenantId,
    locationId: input.locationId,
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    openMinute: input.open,
    closeMinute: input.close,
    note: input.note?.trim() || null,
    createdBy: userId,
  });
}

export async function deleteClosure(tenantId: string, id: string) {
  await db.delete(barberLocationClosures).where(and(eq(barberLocationClosures.tenantId, tenantId), eq(barberLocationClosures.id, id)));
}

export type ScheduleInput = { weekday: number; start: number; end: number }[];

/**
 * Replace a person's schedule at a location: the permanent one (no dates) or
 * a temporary one for a date range (replacing any temporary one with exactly
 * those dates).
 */
export async function setSchedule(
  tenantId: string,
  userId: string,
  input: { barberId: string; locationId: string; rows: ScheduleInput; validFrom?: string | null; validTo?: string | null }
) {
  const from = input.validFrom || null;
  const to = input.validTo || null;
  if ((from && !isDateString(from)) || (to && !isDateString(to)) || (from && to && to < from)) throw new BarbersError("invalidDate");
  for (const r of input.rows) if (r.weekday < 0 || r.weekday > 6 || r.start < 0 || r.end > 1440 || r.end <= r.start) throw new BarbersError("invalidTime");
  const sameScope = and(
    eq(barberSchedules.tenantId, tenantId),
    eq(barberSchedules.barberId, input.barberId),
    eq(barberSchedules.locationId, input.locationId),
    from ? eq(barberSchedules.validFrom, from) : isNull(barberSchedules.validFrom),
    to ? eq(barberSchedules.validTo, to) : isNull(barberSchedules.validTo)
  );
  await db.batch([
    db.delete(barberSchedules).where(sameScope),
    ...(input.rows.length
      ? [
          db.insert(barberSchedules).values(
            input.rows.map((r) => ({
              id: crypto.randomUUID(),
              tenantId,
              barberId: input.barberId,
              locationId: input.locationId,
              weekday: r.weekday,
              startMinute: r.start,
              endMinute: r.end,
              validFrom: from,
              validTo: to,
              createdBy: userId,
            }))
          ),
        ]
      : []),
  ] as unknown as Parameters<typeof db.batch>[0]);
}

/** The services a person may perform (empty = all). */
export async function setAuthorizedServices(tenantId: string, barberId: string, serviceIds: string[]) {
  await db.batch([
    db.delete(barberAuthorizedServices).where(and(eq(barberAuthorizedServices.tenantId, tenantId), eq(barberAuthorizedServices.barberId, barberId))),
    ...(serviceIds.length ? [db.insert(barberAuthorizedServices).values([...new Set(serviceIds)].map((serviceId) => ({ tenantId, barberId, serviceId })))] : []),
  ] as unknown as Parameters<typeof db.batch>[0]);
}

export async function setServiceTimes(tenantId: string, serviceId: string, t: { duration: number; prep: number; finish: number }) {
  if (![t.duration, t.prep, t.finish].every((n) => Number.isInteger(n) && n >= 0 && n <= 600) || t.duration < 5) throw new BarbersError("invalidTime");
  const [row] = await db
    .update(services)
    .set({ durationMinutes: t.duration, prepMinutes: t.prep, finishMinutes: t.finish, updatedAt: new Date() })
    .where(and(eq(services.tenantId, tenantId), eq(services.id, serviceId)))
    .returning();
  if (!row) throw new BarbersError("notFound");
}
