import { eq, and, desc } from "drizzle-orm";
import { db } from "@/db";
import { barberCashOutflows, barberVouchers, barbers } from "@/db/schema";
import type { InferSelectModel } from "drizzle-orm";
import { BarbersError } from "@/lib/barbers/errors";

// ── Raw row types ─────────────────────────────────────────────────────────────

export type VoucherRow = InferSelectModel<typeof barberVouchers>;

// ── UI-ready types ────────────────────────────────────────────────────────────

export type VoucherWithBarberName = VoucherRow & { barberName: string };

// ── Validation ────────────────────────────────────────────────────────────────

async function assertBarberBelongsToTenant(tenantId: string, barberId: string): Promise<void> {
  const [barber] = await db
    .select({ id: barbers.id })
    .from(barbers)
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, barberId)))
    .limit(1);
  if (!barber) throw new BarbersError("notFound");
}

// ── Queries ───────────────────────────────────────────────────────────────────

export type ListVouchersFilter = {
  barberId?: string;
};

/**
 * Vales for this tenant, most recently issued first. `issuedDate` is the
 * business-meaningful ordering key (the day the cash was handed over);
 * `createdAt` only breaks ties between several vales dated the same day.
 */
export async function listVouchers(
  tenantId: string,
  filter: ListVouchersFilter = {}
): Promise<VoucherWithBarberName[]> {
  const conditions = [eq(barberVouchers.tenantId, tenantId)];
  if (filter.barberId) conditions.push(eq(barberVouchers.barberId, filter.barberId));

  const rows = await db
    .select({
      id: barberVouchers.id,
      tenantId: barberVouchers.tenantId,
      barberId: barberVouchers.barberId,
      amount: barberVouchers.amount,
      issuedDate: barberVouchers.issuedDate,
      note: barberVouchers.note,
      category: barberVouchers.category,
      activityId: barberVouchers.activityId,
      ticketId: barberVouchers.ticketId,
      closingFileId: barberVouchers.closingFileId,
      sourceRow: barberVouchers.sourceRow,
      createdBy: barberVouchers.createdBy,
      createdAt: barberVouchers.createdAt,
      firstName: barbers.firstName,
      lastName: barbers.lastName,
    })
    .from(barberVouchers)
    .innerJoin(barbers, eq(barbers.id, barberVouchers.barberId))
    .where(and(...conditions))
    .orderBy(desc(barberVouchers.issuedDate), desc(barberVouchers.createdAt));

  return rows.map(({ firstName, lastName, ...row }) => ({
    ...row,
    barberName: `${firstName} ${lastName}`,
  }));
}

// ── Mutations ─────────────────────────────────────────────────────────────────

export type VoucherInput = {
  barberId: string;
  amount: number;
  issuedDate: string; // YYYY-MM-DD
  note?: string;
};

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Record a vale. The amount is stored exactly as given — no commission, fee or
 * tax math is applied, and nothing from activities.ts is involved: a vale is
 * cash handed over, not earnings.
 */
export async function createVoucher(
  tenantId: string,
  createdBy: string,
  data: VoucherInput
): Promise<VoucherRow> {
  // Never trust a client-submitted barberId: it must belong to THIS tenant.
  await assertBarberBelongsToTenant(tenantId, data.barberId);

  if (!DATE_ONLY_RE.test(data.issuedDate)) {
    throw new BarbersError("invalidDate");
  }
  if (!Number.isFinite(data.amount) || data.amount <= 0) {
    throw new BarbersError("amountPositive");
  }

  const [row] = await db
    .insert(barberVouchers)
    .values({
      id: crypto.randomUUID(),
      tenantId,
      barberId: data.barberId,
      amount: String(data.amount),
      issuedDate: data.issuedDate,
      note: data.note?.trim() ? data.note.trim() : null,
      createdBy,
    })
    .returning();
  return row;
}

/**
 * Deletion is the ONLY correction path — there is no update function, by
 * design. Always scoped by tenantId AND id together, never by id alone.
 */
/** Returns the deleted row (for the audit trail), or null if none matched. */
export async function deleteVoucher(tenantId: string, id: string) {
  // A vale paid out of the register is part of that shift's cash count: it's
  // removed from the register (while the shift is open), not from here.
  const [fromRegister] = await db
    .select({ id: barberCashOutflows.id })
    .from(barberCashOutflows)
    .where(and(eq(barberCashOutflows.tenantId, tenantId), eq(barberCashOutflows.voucherId, id)))
    .limit(1);
  if (fromRegister) throw new BarbersError("valeFromRegister");
  // A service on credit is undone by voiding the service itself (in Vender).
  const [linked] = await db
    .select({ activityId: barberVouchers.activityId })
    .from(barberVouchers)
    .where(and(eq(barberVouchers.tenantId, tenantId), eq(barberVouchers.id, id)))
    .limit(1);
  if (linked?.activityId) throw new BarbersError("valeFromService");
  const [row] = await db
    .delete(barberVouchers)
    .where(and(eq(barberVouchers.tenantId, tenantId), eq(barberVouchers.id, id)))
    .returning();
  return row ?? null;
}
