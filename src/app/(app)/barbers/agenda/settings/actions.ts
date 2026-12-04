"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { barbersAction } from "@/services/barbers/action";
import { auditBarbers } from "@/services/barbers/audit";
import { listLocations } from "@/services/barbers/locations";
import { listBarbersAtLocation } from "@/services/barbers/barbers";
import {
  addClosure,
  deleteClosure,
  listAgendaServices,
  setAuthorizedServices,
  setLocationHours,
  setSchedule,
  setServiceTimes,
  type ScheduleInput,
} from "@/services/barbers/agenda";
import { fmtMinute } from "@/lib/barbers/agenda";
import { BarbersError } from "@/lib/barbers/errors";

/** Agenda configuration: admins only (configure). Every id is checked against the tenant first. */

async function admin(locationId: string) {
  const me = await requireBarbersAccess(["configure"]);
  if (!(await listLocations(me.tenant.id)).some((l) => l.id === locationId)) throw new BarbersError("notFound");
  return me;
}

async function personAt(tenantId: string, locationId: string, barberId: string) {
  const person = (await listBarbersAtLocation(tenantId, locationId)).find((b) => b.id === barberId);
  if (!person) throw new BarbersError("barberNotAtLocation");
  return person;
}

function done() {
  revalidatePath("/barbers/agenda/settings");
  revalidatePath("/barbers/agenda");
}

export async function setLocationHoursAction(locationId: string, rows: { weekday: number; open: number | null; close: number | null }[]) {
  return barbersAction(async () => {
    const me = await admin(locationId);
    await setLocationHours(me.tenant.id, locationId, rows);
    await auditBarbers(me.tenant.id, me.userId, "agenda.hours", {
      entityId: locationId,
      summary: Object.fromEntries(rows.map((r) => [`d${r.weekday}`, r.open == null || r.close == null ? "—" : `${fmtMinute(r.open)}–${fmtMinute(r.close)}`])),
    });
    done();
  });
}

export async function addClosureAction(input: { locationId: string; dateFrom: string; dateTo: string; open: number | null; close: number | null; note?: string | null }) {
  return barbersAction(async () => {
    const me = await admin(input.locationId);
    await addClosure(me.tenant.id, me.userId, input);
    await auditBarbers(me.tenant.id, me.userId, "agenda.hours", {
      entityId: input.locationId,
      summary: {
        from: input.dateFrom,
        to: input.dateTo,
        hours: input.open == null || input.close == null ? "—" : `${fmtMinute(input.open)}–${fmtMinute(input.close)}`,
        note: input.note?.trim() || null,
      },
    });
    done();
  });
}

export async function deleteClosureAction(locationId: string, id: string) {
  return barbersAction(async () => {
    const me = await admin(locationId);
    await deleteClosure(me.tenant.id, id);
    await auditBarbers(me.tenant.id, me.userId, "agenda.hours", { entityId: locationId, summary: { removedClosure: id } });
    done();
  });
}

export async function setScheduleAction(input: { barberId: string; locationId: string; rows: ScheduleInput; validFrom?: string | null; validTo?: string | null }) {
  return barbersAction(async () => {
    const me = await admin(input.locationId);
    await personAt(me.tenant.id, input.locationId, input.barberId);
    await setSchedule(me.tenant.id, me.userId, input);
    await auditBarbers(me.tenant.id, me.userId, "agenda.schedule", {
      barberId: input.barberId,
      entityId: input.barberId,
      summary: {
        from: input.validFrom || null,
        to: input.validTo || null,
        rows: input.rows.map((r) => `${r.weekday}:${fmtMinute(r.start)}–${fmtMinute(r.end)}`).join(", ") || "—",
      },
    });
    done();
  });
}

export async function setAuthorizedServicesAction(locationId: string, barberId: string, serviceIds: string[]) {
  return barbersAction(async () => {
    const me = await admin(locationId);
    await personAt(me.tenant.id, locationId, barberId);
    const known = new Set((await listAgendaServices(me.tenant.id, locationId)).map((s) => s.id));
    if (serviceIds.some((id) => !known.has(id))) throw new BarbersError("notFound");
    await setAuthorizedServices(me.tenant.id, barberId, serviceIds);
    await auditBarbers(me.tenant.id, me.userId, "agenda.services", { barberId, entityId: barberId, summary: { services: serviceIds.length || "all" } });
    done();
  });
}

export async function setServiceTimesAction(locationId: string, serviceId: string, times: { duration: number; prep: number; finish: number }) {
  return barbersAction(async () => {
    const me = await admin(locationId);
    await setServiceTimes(me.tenant.id, serviceId, times);
    await auditBarbers(me.tenant.id, me.userId, "agenda.services", {
      entityId: serviceId,
      summary: { duration: times.duration, prep: times.prep, finish: times.finish },
    });
    revalidatePath("/barbers/services");
    done();
  });
}
