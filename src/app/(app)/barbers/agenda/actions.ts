"use server";

import { revalidatePath } from "next/cache";
import { canUseLocation, requireBarbersAccess, requireBarbersLocation } from "@/services/barbers/roles";
import { barbersAction } from "@/services/barbers/action";
import { auditBarbers, diffFields } from "@/services/barbers/audit";
import {
  bookAppointment,
  createBlock,
  getAppointment,
  getBlock,
  removeBlock,
  rescheduleAppointment,
  setAppointmentStatus,
  type AppointmentInput,
  type BlockInput,
} from "@/services/barbers/agenda";
import { fmtMinute, type AppointmentStatus } from "@/lib/barbers/agenda";
import { BarbersError } from "@/lib/barbers/errors";

/**
 * Agenda actions (front desk: the "operate" area, at the person's own
 * locations). Booking over a conflict is for admins only, with a reason.
 */

function done() {
  revalidatePath("/barbers/agenda");
}

const when = (date: string, start: number) => `${date} ${fmtMinute(start)}`;

export async function bookAppointmentAction(input: AppointmentInput) {
  return barbersAction(async () => {
    const me = await requireBarbersLocation(["operate"], input.locationId);
    const result = await bookAppointment(me.tenant.id, me, input);
    if (result.ok) {
      await auditBarbers(me.tenant.id, me.userId, "appointment.created", {
        barberId: input.barberId,
        entityId: result.id,
        summary: { customer: input.customerName.trim(), when: when(input.date, input.startMinute), overlap: input.overlapReason?.trim() || null },
        reason: input.overlapReason?.trim() || null,
      });
      done();
    }
    return result;
  });
}

async function appointmentAtMyLocation(id: string) {
  const me = await requireBarbersAccess(["operate"]);
  const appt = await getAppointment(me.tenant.id, id);
  if (!appt) throw new BarbersError("notFound");
  if (!canUseLocation(me, appt.locationId)) throw new BarbersError("locationNotAllowed");
  return { me, appt };
}

export async function updateAppointmentAction(id: string, input: AppointmentInput) {
  return barbersAction(async () => {
    const { me } = await appointmentAtMyLocation(id);
    const { result, before } = await rescheduleAppointment(me.tenant.id, me, id, input);
    if (result.ok) {
      const after = await getAppointment(me.tenant.id, id);
      const snap = (a: NonNullable<typeof after>) => ({
        barberId: a.barberId,
        date: a.businessDate,
        start: fmtMinute(a.startMinute),
        end: fmtMinute(a.endMinute),
        customer: a.customerName,
        phone: a.customerPhone,
        services: a.services.map((x) => x.serviceName).join(", "),
        notes: a.notes,
      });
      const changes = after ? diffFields<Record<string, unknown>>(snap(before), snap(after), ["barberId", "date", "start", "end", "customer", "phone", "services", "notes"]) : {};
      await auditBarbers(me.tenant.id, me.userId, "appointment.updated", {
        barberId: input.barberId,
        entityId: id,
        summary: { customer: input.customerName.trim(), when: when(input.date, input.startMinute) },
        changes,
        reason: input.overlapReason?.trim() || null,
      });
      done();
    }
    return result;
  });
}

export async function setAppointmentStatusAction(id: string, status: AppointmentStatus, reason?: string | null) {
  return barbersAction(async () => {
    const { me } = await appointmentAtMyLocation(id);
    const before = await setAppointmentStatus(me.tenant.id, me.userId, id, status, reason);
    await auditBarbers(me.tenant.id, me.userId, "appointment.status", {
      barberId: before.barberId,
      entityId: id,
      summary: { customer: before.customerName, when: when(before.businessDate, before.startMinute) },
      changes: { status: [before.status, status] },
      reason: reason?.trim() || null,
    });
    done();
  });
}

export async function createBlockAction(input: BlockInput) {
  return barbersAction(async () => {
    const me = await requireBarbersLocation(["operate"], input.locationId);
    const row = await createBlock(me.tenant.id, me, input);
    await auditBarbers(me.tenant.id, me.userId, "block.created", {
      barberId: input.barberId,
      entityId: row.id,
      summary: {
        kind: input.kind,
        from: input.dateFrom,
        to: input.dateTo === undefined ? input.dateFrom : (input.dateTo ?? null),
        time: input.startMinute != null && input.endMinute != null ? `${fmtMinute(input.startMinute)}–${fmtMinute(input.endMinute)}` : null,
      },
      reason: input.reason?.trim() || null,
    });
    done();
  });
}

export async function removeBlockAction(id: string, reason: string, onlyDate?: string | null) {
  return barbersAction(async () => {
    const me = await requireBarbersAccess(["operate"]);
    const block = await getBlock(me.tenant.id, id);
    if (!block) throw new BarbersError("notFound");
    if (!canUseLocation(me, block.locationId)) throw new BarbersError("locationNotAllowed");
    await removeBlock(me.tenant.id, me, id, reason, onlyDate);
    await auditBarbers(me.tenant.id, me.userId, "block.deleted", {
      barberId: block.barberId,
      entityId: id,
      summary: { kind: block.kind, from: block.dateFrom, to: block.dateTo, onlyDate: onlyDate ?? null },
      reason: reason.trim(),
    });
    done();
  });
}
