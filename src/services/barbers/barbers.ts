import { eq, and, inArray, getTableColumns, or } from "drizzle-orm";
import { db } from "@/db";
import { barbers, barberLocations, locations, services, barberServiceRates } from "@/db/schema";
import { resolveEffectiveCommissionRates } from "./activities";
import type { InferSelectModel } from "drizzle-orm";
import { BarbersError } from "@/lib/barbers/errors";

// ── Raw row types ─────────────────────────────────────────────────────────────

export type BarberRow = InferSelectModel<typeof barbers>;

// ── Composite types ───────────────────────────────────────────────────────────

export type BarberAssignedLocation = {
  locationId: string;
  name: string;
  status: "active" | "inactive";
};

export type BarberEffectiveRate = {
  serviceId: string;
  serviceName: string;
  category: string | null;
  defaultCommissionRate: number;
  commissionRate: number; // effective rate: override if present, else default
  source: "override" | "barber" | "default";
};

export type BarberWithRelations = BarberRow & {
  assignedLocations: BarberAssignedLocation[];
  effectiveRates: BarberEffectiveRate[];
};

// ── Queries ───────────────────────────────────────────────────────────────────

export async function listBarbers(tenantId: string): Promise<BarberRow[]> {
  return db
    .select()
    .from(barbers)
    .where(eq(barbers.tenantId, tenantId))
    .orderBy(barbers.firstName, barbers.lastName);
}

/** Active barbers permanently assigned to work at this location (barberLocations). */
export async function listBarbersAtLocation(tenantId: string, locationId: string): Promise<BarberRow[]> {
  return db
    .select(getTableColumns(barbers))
    .from(barberLocations)
    .innerJoin(barbers, eq(barbers.id, barberLocations.barberId))
    .where(
      and(
        eq(barberLocations.tenantId, tenantId),
        eq(barberLocations.locationId, locationId),
        eq(barbers.status, "active"),
        // Staff (cashiers…) don't perform services, unless marked as also providing them.
        or(eq(barbers.kind, "professional"), eq(barbers.providesServices, true))
      )
    )
    .orderBy(barbers.firstName, barbers.lastName);
}

export async function setBarberPhoto(tenantId: string, id: string, photoUrl: string | null) {
  await db.update(barbers).set({ photoUrl, updatedAt: new Date() }).where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, id)));
}

/** Just the barbers row (no relations) — for before/after comparisons. */
export async function getBarberRow(tenantId: string, id: string): Promise<BarberRow | null> {
  const [row] = await db
    .select()
    .from(barbers)
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, id)))
    .limit(1);
  return row ?? null;
}

export async function getBarber(tenantId: string, id: string): Promise<BarberWithRelations | null> {
  const [row] = await db
    .select()
    .from(barbers)
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, id)))
    .limit(1);

  if (!row) return null;

  const [locationRows, activeServices] = await Promise.all([
    db
      .select({ locationId: barberLocations.locationId, name: locations.name, status: locations.status })
      .from(barberLocations)
      .innerJoin(locations, eq(locations.id, barberLocations.locationId))
      .where(and(eq(barberLocations.tenantId, tenantId), eq(barberLocations.barberId, id))),
    // Only active services are offered for rate configuration — status filtering
    // is this list-builder's concern, not the rate resolver's.
    db
      .select()
      .from(services)
      .where(and(eq(services.tenantId, tenantId), eq(services.status, "active")))
      .orderBy(services.name),
  ]);

  // Single canonical "override else default" resolution (shared with logActivity).
  const rateByService = await resolveEffectiveCommissionRates(tenantId, id, activeServices);

  return {
    ...row,
    assignedLocations: locationRows.map((r) => ({ locationId: r.locationId, name: r.name, status: r.status })),
    effectiveRates: activeServices.map((s) => {
      const resolved = rateByService.get(s.id)!;
      return {
        serviceId: s.id,
        serviceName: s.name,
        category: s.category,
        defaultCommissionRate: resolved.defaultCommissionRate,
        commissionRate: resolved.rate,
        source: resolved.source,
      };
    }),
  };
}

// ── Mutations ─────────────────────────────────────────────────────────────────

export type BarberInput = {
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  status: BarberRow["status"];
  notes?: string;
  tags?: string[];
  /** "professional" (settled) or "staff" (deductions account only). */
  kind?: "professional" | "staff";
  /** Staff only: also performs services (shown in Vender/Agenda, settled for them). */
  providesServices?: boolean;
  specialty?: string | null;
};

function checkKind(kind: string | undefined) {
  if (kind !== undefined && kind !== "professional" && kind !== "staff") throw new BarbersError("invalidInput");
}

export async function createBarber(
  tenantId: string,
  createdBy: string,
  data: BarberInput
): Promise<BarberRow> {
  checkKind(data.kind);
  const [row] = await db
    .insert(barbers)
    .values({
      id: crypto.randomUUID(),
      tenantId,
      createdBy,
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone ?? null,
      email: data.email ?? null,
      status: data.status,
      notes: data.notes ?? null,
      tags: data.tags ?? [],
      kind: data.kind ?? "professional",
      providesServices: data.kind === "staff" && data.providesServices === true,
      specialty: data.specialty?.trim() || null,
    })
    .returning();
  return row;
}

export async function updateBarber(
  tenantId: string,
  id: string,
  data: Partial<BarberInput>
): Promise<BarberRow | null> {
  checkKind(data.kind);
  const [row] = await db
    .update(barbers)
    .set({
      ...data,
      // Only staff can be marked as also providing services; professionals always do.
      providesServices: data.kind === "professional" ? false : data.providesServices,
      specialty: data.specialty !== undefined ? data.specialty?.trim() || null : undefined,
      phone: data.phone !== undefined ? (data.phone ?? null) : undefined,
      email: data.email !== undefined ? (data.email ?? null) : undefined,
      notes: data.notes !== undefined ? (data.notes ?? null) : undefined,
      updatedAt: new Date(),
    })
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, id)))
    .returning();
  return row ?? null;
}

// ── Settlement profile ───────────────────────────────────────────────────────

/** How a barber is paid at settlement time. See lib/barbers/settlement.ts. */
export type BarberSettlementProfileInput = {
  appliesMaintenance: boolean;
  ivaBaseRate: number; // 0–1
  ivaInformative: boolean;
  fortnightlyAddition: number; // ≥ 0
  shortfallToSalary: boolean;
  fixedCommissionRate: number | null; // 0–1, null = by service / closing
};

export async function updateBarberSettlementProfile(
  tenantId: string,
  id: string,
  data: BarberSettlementProfileInput
): Promise<BarberRow | null> {
  if (!Number.isFinite(data.ivaBaseRate) || data.ivaBaseRate < 0 || data.ivaBaseRate > 1) {
    throw new BarbersError("ivaBaseRange");
  }
  if (!Number.isFinite(data.fortnightlyAddition) || data.fortnightlyAddition < 0) {
    throw new BarbersError("additionNegative");
  }
  if (data.fixedCommissionRate != null && (!Number.isFinite(data.fixedCommissionRate) || data.fixedCommissionRate <= 0 || data.fixedCommissionRate > 1)) {
    throw new BarbersError("rateOutOfRange");
  }

  const [row] = await db
    .update(barbers)
    .set({
      appliesMaintenance: data.appliesMaintenance,
      ivaBaseRate: String(data.ivaBaseRate),
      ivaInformative: data.ivaInformative,
      fortnightlyAddition: String(data.fortnightlyAddition),
      shortfallToSalary: data.shortfallToSalary,
      fixedCommissionRate: data.fixedCommissionRate != null ? String(data.fixedCommissionRate) : null,
      updatedAt: new Date(),
    })
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, id)))
    .returning();
  return row ?? null;
}

// ── Payment details ──────────────────────────────────────────────────────────

export type BarberPaymentDetailsInput = {
  idNumber: string;
  iban: string;
  bankName?: string | null;
  aliases: string[];
};

/** "cr05 0152 0200 1026 2840 66" → "CR05015202001026284066". */
export function normalizeIban(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export async function updateBarberPaymentDetails(
  tenantId: string,
  id: string,
  data: BarberPaymentDetailsInput
): Promise<BarberRow | null> {
  const iban = normalizeIban(data.iban);
  // Generic IBAN shape; a Costa Rican one is CR + 20 digits.
  if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) {
    throw new BarbersError("invalidIban");
  }
  const seen = new Set<string>();
  const aliases = data.aliases
    .map((a) => a.trim())
    .filter((a) => a && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));

  const [row] = await db
    .update(barbers)
    .set({
      idNumber: data.idNumber.trim() || null,
      iban: iban || null,
      ...(data.bankName !== undefined ? { bankName: data.bankName?.trim() || null } : {}),
      aliases,
      updatedAt: new Date(),
    })
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, id)))
    .returning();
  return row ?? null;
}

// ── Barber <-> Location assignment (replace-all semantics) ──────────────────

export async function setBarberLocations(
  tenantId: string,
  barberId: string,
  locationIds: string[]
): Promise<void> {
  // Validate the barber belongs to this tenant.
  const [barber] = await db
    .select({ id: barbers.id })
    .from(barbers)
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, barberId)))
    .limit(1);
  if (!barber) throw new BarbersError("notFound");

  // Validate every location id actually belongs to this tenant.
  const uniqueIds = Array.from(new Set(locationIds));
  if (uniqueIds.length > 0) {
    const validLocations = await db
      .select({ id: locations.id })
      .from(locations)
      .where(and(eq(locations.tenantId, tenantId), inArray(locations.id, uniqueIds)));
    if (validLocations.length !== uniqueIds.length) {
      throw new BarbersError("notFound");
    }
  }

  // The Neon HTTP driver used by this project does not support transactions,
  // so this can't be a delete-all-then-insert-all inside one. Instead, diff
  // against the current assignments and issue only the adds/removes needed —
  // this also avoids a brief window with zero locations assigned.
  const currentRows = await db
    .select({ locationId: barberLocations.locationId })
    .from(barberLocations)
    .where(and(eq(barberLocations.tenantId, tenantId), eq(barberLocations.barberId, barberId)));
  const currentIds = new Set(currentRows.map((r) => r.locationId));
  const nextIds = new Set(uniqueIds);

  const toAdd = uniqueIds.filter((id) => !currentIds.has(id));
  const toRemove = Array.from(currentIds).filter((id) => !nextIds.has(id));

  if (toRemove.length > 0) {
    await db
      .delete(barberLocations)
      .where(
        and(
          eq(barberLocations.tenantId, tenantId),
          eq(barberLocations.barberId, barberId),
          inArray(barberLocations.locationId, toRemove)
        )
      );
  }
  if (toAdd.length > 0) {
    await db
      .insert(barberLocations)
      .values(toAdd.map((locationId) => ({ barberId, locationId, tenantId })))
      .onConflictDoNothing();
  }
}

// ── Barber <-> Service commission overrides ──────────────────────────────────

async function assertBarberAndServiceBelongToTenant(
  tenantId: string,
  barberId: string,
  serviceId: string
): Promise<void> {
  const [[barber], [service]] = await Promise.all([
    db.select({ id: barbers.id }).from(barbers).where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, barberId))).limit(1),
    db.select({ id: services.id }).from(services).where(and(eq(services.tenantId, tenantId), eq(services.id, serviceId))).limit(1),
  ]);
  if (!barber) throw new BarbersError("notFound");
  if (!service) throw new BarbersError("notFound");
}

export async function setBarberServiceRate(
  tenantId: string,
  barberId: string,
  serviceId: string,
  commissionRate: number
): Promise<number | null> {
  await assertBarberAndServiceBelongToTenant(tenantId, barberId, serviceId);
  const previous = await getRateOverride(tenantId, barberId, serviceId);

  await db
    .insert(barberServiceRates)
    .values({
      barberId,
      serviceId,
      tenantId,
      commissionRate: String(commissionRate),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [barberServiceRates.tenantId, barberServiceRates.barberId, barberServiceRates.serviceId],
      set: { commissionRate: String(commissionRate), updatedAt: new Date() },
    });
  return previous;
}

/** The barber's override rate for a service, or null if they use the default. */
async function getRateOverride(tenantId: string, barberId: string, serviceId: string): Promise<number | null> {
  const [row] = await db
    .select({ rate: barberServiceRates.commissionRate })
    .from(barberServiceRates)
    .where(
      and(
        eq(barberServiceRates.tenantId, tenantId),
        eq(barberServiceRates.barberId, barberId),
        eq(barberServiceRates.serviceId, serviceId)
      )
    )
    .limit(1);
  return row ? Number(row.rate) : null;
}

export async function removeBarberServiceRate(
  tenantId: string,
  barberId: string,
  serviceId: string
): Promise<number | null> {
  await assertBarberAndServiceBelongToTenant(tenantId, barberId, serviceId);
  const previous = await getRateOverride(tenantId, barberId, serviceId);

  await db
    .delete(barberServiceRates)
    .where(
      and(
        eq(barberServiceRates.tenantId, tenantId),
        eq(barberServiceRates.barberId, barberId),
        eq(barberServiceRates.serviceId, serviceId)
      )
    );
  return previous;
}
