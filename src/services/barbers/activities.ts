import { eq, and, gte, lte, desc, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { barberActivities, barberAuthorizedServices, barbers, locations, services, locationServices, paymentMethods } from "@/db/schema";
import { serviceAuthorizationProblem } from "@/lib/barbers/agenda";
import { getPaymentMethodFeeRate } from "./payment-methods";
import { getBarberSettings } from "./settings";
import { lineCommission } from "@/lib/barbers/settlement";
import { commissionRateOn } from "@/lib/barbers/rate-schedule";
import { businessDateOf, todayBusinessDate } from "@/lib/barbers/dates";
import { loadRateContext } from "./rate-changes";
import { getActiveShiftId } from "./cash-register";
import type { InferSelectModel } from "drizzle-orm";
import { BarbersError } from "@/lib/barbers/errors";

// ── Raw row types ─────────────────────────────────────────────────────────────

export type BarberActivityRow = InferSelectModel<typeof barberActivities>;

// ── UI-ready types ────────────────────────────────────────────────────────────

export type ActivityListItem = {
  id: string;
  tenantId: string;
  barberId: string;
  barberName: string;
  locationId: string;
  locationName: string;
  serviceId: string | null; // null for lines imported from a daily closing
  serviceName: string; // catalog name, or the closing's description
  paymentMethodId: string;
  paymentMethodName: string;
  paymentMethodFeeRate: number;
  customerName: string | null;
  priceCharged: number;
  commissionRate: number;
  commissionAmount: number;
  performedAt: Date;
  status: BarberActivityStatus;
  statusReason: string | null;
  warrantyOfActivityId: string | null;
  ticketId?: string | null; // Vender ticket (customer receipt at /barbers/tickets/[id])
  createdBy: string;
  createdAt: Date;
};

export type BarberActivityStatus = BarberActivityRow["status"];

// ── Commission math ───────────────────────────────────────────────────────────

/**
 * THE per-line commission stored on barber_activities.commission_amount:
 *
 *   commissionAmount = (priceCharged / (1 + ivaRate)) × effectiveCommissionRate
 *
 * i.e. commission on the IVA-free base, BEFORE expenses. The payment method's
 * fee (card "datáfono") is NOT applied here any more: it is a separate
 * settlement deduction on the base (see src/lib/barbers/settlement.ts), and the
 * fee rate is still snapshotted on the row for that purpose.
 *
 * Rounded to céntimos for display only — settlements recompute from the raw
 * line fields and never sum these stored rounded values.
 *
 * Every write path (logActivity, logActivityBatch, updateActivity) must go
 * through this function so they can never drift apart.
 */
export function computeCommissionAmount(
  priceCharged: number,
  commissionRate: number,
  ivaRate: number
): number {
  return lineCommission(priceCharged, commissionRate, ivaRate).toDecimalPlaces(2).toNumber();
}

// ── Resolvers ─────────────────────────────────────────────────────────────────

export type EffectiveCommissionRate = { rate: number; source: "override" | "barber" | "default" };

/**
 * CANONICAL resolver for the effective commission rate of a barber+service:
 * the barber's per-service override if one exists, else the barber's fixed
 * rate (barbers.fixed_commission_rate), else the service's
 * default_commission_rate. Returns null if the service itself can't be found
 * for this tenant.
 *
 * Deliberately does NOT filter by service status. Status filtering is the
 * concern of whoever builds a *list* of services to offer the user (e.g. the
 * entry form only offers active services). Given an exact barberId+serviceId,
 * the rate that applies is well-defined regardless of whether the service is
 * currently active — historical corrections on retired services still need it.
 */
export async function getEffectiveCommissionRate(
  tenantId: string,
  barberId: string,
  serviceId: string,
  date: string = todayBusinessDate()
): Promise<EffectiveCommissionRate | null> {
  const [[serviceRow], ctx] = await Promise.all([
    db
      .select({ defaultCommissionRate: services.defaultCommissionRate })
      .from(services)
      .where(and(eq(services.tenantId, tenantId), eq(services.id, serviceId)))
      .limit(1),
    loadRateContext(tenantId, barberId),
  ]);
  if (!serviceRow) return null;
  const { rate, source } = commissionRateOn(
    ctx.changes,
    ctx.baselines,
    serviceId,
    date,
    parseFloat(serviceRow.defaultCommissionRate)
  );
  return rate == null ? null : { rate, source };
}

export type EffectiveRateForService = EffectiveCommissionRate & {
  serviceId: string;
  defaultCommissionRate: number;
};

/**
 * Batch form of {@link getEffectiveCommissionRate}: resolves the effective rate
 * for one barber across many services in two queries instead of 2N. Applies the
 * exact same "override else default" rule as the canonical single resolver, so
 * list views and the single-lookup path can never disagree.
 *
 * `serviceRows` is supplied by the caller, which is also what decides which
 * services belong in the list (e.g. active-only) — status filtering stays a
 * concern of the caller, not of rate resolution.
 */
export async function resolveEffectiveCommissionRates(
  tenantId: string,
  barberId: string,
  serviceRows: { id: string; defaultCommissionRate: string }[],
  date: string = todayBusinessDate()
): Promise<Map<string, EffectiveRateForService>> {
  const ctx = await loadRateContext(tenantId, barberId);
  const result = new Map<string, EffectiveRateForService>();
  for (const s of serviceRows) {
    const defaultRate = parseFloat(s.defaultCommissionRate);
    const { rate, source } = commissionRateOn(ctx.changes, ctx.baselines, s.id, date, defaultRate);
    result.set(s.id, { serviceId: s.id, defaultCommissionRate: defaultRate, rate: rate ?? defaultRate, source });
  }
  return result;
}

export async function getLocationServicePrice(
  tenantId: string,
  locationId: string,
  serviceId: string
): Promise<number | null> {
  const [row] = await db
    .select({ price: locationServices.price })
    .from(locationServices)
    .where(
      and(
        eq(locationServices.tenantId, tenantId),
        eq(locationServices.locationId, locationId),
        eq(locationServices.serviceId, serviceId)
      )
    )
    .limit(1);

  return row ? parseFloat(row.price) : null;
}

// ── Mutations ─────────────────────────────────────────────────────────────────

/**
 * NOTE: there is deliberately no `commissionRate` or `paymentMethodFeeRate`
 * field here. Both are authoritative payout data and are always resolved
 * server-side from the DB (via getEffectiveCommissionRate and
 * getPaymentMethodFeeRate) — a caller must not be able to supply either.
 */
export type LogActivityInput = {
  barberId: string;
  locationId: string;
  serviceId: string;
  paymentMethodId: string;
  customerName?: string;
  priceCharged: number;
  performedAt?: string; // ISO datetime; defaults to now
};

async function assertActivityRefsBelongToTenant(
  tenantId: string,
  barberId: string,
  locationId: string,
  serviceId: string | null,
  paymentMethodId: string
): Promise<void> {
  const [[barber], [location], serviceRows, [paymentMethod]] = await Promise.all([
    db.select({ id: barbers.id }).from(barbers).where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, barberId))).limit(1),
    db.select({ id: locations.id }).from(locations).where(and(eq(locations.tenantId, tenantId), eq(locations.id, locationId))).limit(1),
    // serviceId is null for the batch path, which validates its own (many)
    // service ids in one inArray query instead.
    serviceId == null
      ? Promise.resolve([{ id: serviceId }])
      : db.select({ id: services.id }).from(services).where(and(eq(services.tenantId, tenantId), eq(services.id, serviceId))).limit(1),
    db.select({ id: paymentMethods.id }).from(paymentMethods).where(and(eq(paymentMethods.tenantId, tenantId), eq(paymentMethods.id, paymentMethodId))).limit(1),
  ]);
  if (!barber) throw new BarbersError("notFound");
  if (!location) throw new BarbersError("notFound");
  if (!serviceRows[0]) throw new BarbersError("notFound");
  if (!paymentMethod) throw new BarbersError("notFound");
}

/**
 * Log a barber activity. The commission RATE, the payment method FEE RATE and
 * the resulting commission AMOUNT are all resolved/computed server-side: the
 * rate from getEffectiveCommissionRate(barber, service), the fee from
 * getPaymentMethodFeeRate(paymentMethod), and the amount from
 * computeCommissionAmount. Nothing payout-related is ever trusted from the
 * caller. Both resolved rates are snapshotted onto the row so later edits to the
 * service, the barber's override or the payment method's fee can never
 * retroactively change a historical payout.
 */
export async function logActivity(
  tenantId: string,
  createdBy: string,
  data: LogActivityInput
): Promise<BarberActivityRow> {
  await assertActivityRefsBelongToTenant(
    tenantId,
    data.barberId,
    data.locationId,
    data.serviceId,
    data.paymentMethodId
  );

  const saleDate = businessDateOf(data.performedAt ? new Date(data.performedAt) : new Date());
  const [effective, feeRate, settings, cashShiftId] = await Promise.all([
    getEffectiveCommissionRate(tenantId, data.barberId, data.serviceId, saleDate),
    getPaymentMethodFeeRate(tenantId, data.paymentMethodId),
    getBarberSettings(tenantId),
    getActiveShiftId(tenantId, data.locationId, saleDate),
  ]);
  if (!effective) throw new BarbersError("rateUnresolved");
  if (feeRate == null) throw new BarbersError("rateUnresolved");

  const commissionRate = effective.rate;
  const commissionAmount = computeCommissionAmount(data.priceCharged, commissionRate, settings.ivaRate);

  const [row] = await db
    .insert(barberActivities)
    .values({
      id: crypto.randomUUID(),
      tenantId,
      barberId: data.barberId,
      locationId: data.locationId,
      serviceId: data.serviceId,
      paymentMethodId: data.paymentMethodId,
      customerName: data.customerName ?? null,
      priceCharged: String(data.priceCharged),
      commissionRate: String(commissionRate),
      paymentMethodFeeRate: String(feeRate),
      commissionAmount: String(commissionAmount),
      performedAt: data.performedAt ? new Date(data.performedAt) : new Date(),
      cashShiftId,
      createdBy,
    })
    .returning();
  return row;
}

export type LogActivityBatchInput = {
  barberId: string;
  locationId: string;
  paymentMethodId: string;
  customerName?: string;
  performedAt?: string; // ISO datetime; defaults to now
  lines: { serviceId: string; priceCharged: number }[]; // must be non-empty
};

/**
 * Log several services for one barber + payment method in a single write — the
 * front desk's normal case (a customer gets a cut, a beard trim and a wash, all
 * paid together).
 *
 * DO NOT wrap this in `db.transaction()`. This project uses the Neon HTTP driver
 * (drizzle-orm/neon-http), which has no transaction support and throws
 * "No transactions support in neon-http driver" at runtime — that exact bug was
 * already hit and fixed elsewhere in this module (see setBarberLocations). It
 * isn't needed here either: every row is inserted by ONE multi-row INSERT
 * statement, which Postgres applies atomically on its own. Rewriting this as a
 * loop of inserts, or as separate statements inside a transaction, would
 * *remove* the all-or-nothing guarantee rather than add it — and that guarantee
 * is what lets the UI safely offer "retry the same cart" after a failure.
 *
 * All validation and rate resolution happens BEFORE any insert values are built,
 * so a validation failure writes nothing at all.
 */
export async function logActivityBatch(
  tenantId: string,
  createdBy: string,
  data: LogActivityBatchInput
): Promise<BarberActivityRow[]> {
  if (data.lines.length === 0) throw new BarbersError("emptyBatch");
  const values = await prepareActivityBatch(tenantId, createdBy, data);
  // One statement — see the transaction note above.
  return db.insert(barberActivities).values(values).returning();
}

/**
 * Validate a batch and build its rows without writing them, so a caller can
 * write them together with other rows in one db.batch (a mixed ticket).
 */
export async function prepareActivityBatch(
  tenantId: string,
  createdBy: string,
  data: LogActivityBatchInput
): Promise<(typeof barberActivities.$inferInsert)[]> {

  // Validate the shared refs (barber, location, payment method) once.
  await assertActivityRefsBelongToTenant(
    tenantId,
    data.barberId,
    data.locationId,
    null,
    data.paymentMethodId
  );

  // Validate every distinct service in one tenant-scoped query rather than N
  // lookups: if the returned count doesn't match the distinct count, at least
  // one service id doesn't belong to this tenant.
  const distinctServiceIds = Array.from(new Set(data.lines.map((l) => l.serviceId)));
  const serviceRows = await db
    .select({ id: services.id, defaultCommissionRate: services.defaultCommissionRate })
    .from(services)
    .where(and(eq(services.tenantId, tenantId), inArray(services.id, distinctServiceIds)));
  if (serviceRows.length !== distinctServiceIds.length) {
    throw new BarbersError("notFound");
  }

  // Only services an admin assigned to this person (Brayan, Dec 2026).
  const authorized = await db
    .select({ serviceId: barberAuthorizedServices.serviceId })
    .from(barberAuthorizedServices)
    .where(and(eq(barberAuthorizedServices.tenantId, tenantId), eq(barberAuthorizedServices.barberId, data.barberId)));
  const notAllowed = serviceAuthorizationProblem(authorized.map((a) => a.serviceId), distinctServiceIds);
  if (notAllowed) throw new BarbersError(notAllowed);

  // Resolve every rate up front: effective commission rates for all services in
  // one batch query, and the payment method's fee rate once for the whole cart.
  const saleDate = businessDateOf(data.performedAt ? new Date(data.performedAt) : new Date());
  const [rateByService, feeRate, settings, cashShiftId] = await Promise.all([
    resolveEffectiveCommissionRates(tenantId, data.barberId, serviceRows, saleDate),
    getPaymentMethodFeeRate(tenantId, data.paymentMethodId),
    getBarberSettings(tenantId),
    // The register shift open at this location (null = recorded with it closed).
    getActiveShiftId(tenantId, data.locationId, saleDate),
  ]);
  if (feeRate == null) throw new BarbersError("rateUnresolved");

  const performedAt = data.performedAt ? new Date(data.performedAt) : new Date();
  const customerName = data.customerName ?? null;

  const values = data.lines.map((line) => {
    const resolved = rateByService.get(line.serviceId);
    if (!resolved) throw new BarbersError("rateUnresolved");
    return {
      id: crypto.randomUUID(),
      tenantId,
      barberId: data.barberId,
      locationId: data.locationId,
      serviceId: line.serviceId,
      paymentMethodId: data.paymentMethodId,
      customerName,
      priceCharged: String(line.priceCharged),
      commissionRate: String(resolved.rate),
      paymentMethodFeeRate: String(feeRate),
      commissionAmount: String(computeCommissionAmount(line.priceCharged, resolved.rate, settings.ivaRate)),
      performedAt,
      cashShiftId,
      createdBy,
    };
  });
  return values;
}

export type ListActivitiesFilter = {
  barberId?: string;
  locationId?: string;
  dateFrom?: Date;
  dateTo?: Date;
};

export async function listActivities(
  tenantId: string,
  filter: ListActivitiesFilter = {}
): Promise<ActivityListItem[]> {
  const conditions = [eq(barberActivities.tenantId, tenantId)];
  if (filter.barberId) conditions.push(eq(barberActivities.barberId, filter.barberId));
  if (filter.locationId) conditions.push(eq(barberActivities.locationId, filter.locationId));
  if (filter.dateFrom) conditions.push(gte(barberActivities.performedAt, filter.dateFrom));
  if (filter.dateTo) conditions.push(lte(barberActivities.performedAt, filter.dateTo));

  const rows = await db
    .select({
      id: barberActivities.id,
      tenantId: barberActivities.tenantId,
      barberId: barberActivities.barberId,
      firstName: barbers.firstName,
      lastName: barbers.lastName,
      locationId: barberActivities.locationId,
      locationName: locations.name,
      serviceId: barberActivities.serviceId,
      serviceName: services.name,
      description: barberActivities.description,
      paymentMethodId: barberActivities.paymentMethodId,
      paymentMethodName: paymentMethods.name,
      paymentMethodFeeRate: barberActivities.paymentMethodFeeRate,
      customerName: barberActivities.customerName,
      priceCharged: barberActivities.priceCharged,
      commissionRate: barberActivities.commissionRate,
      commissionAmount: barberActivities.commissionAmount,
      performedAt: barberActivities.performedAt,
      status: barberActivities.status,
      statusReason: barberActivities.statusReason,
      warrantyOfActivityId: barberActivities.warrantyOfActivityId,
      ticketId: barberActivities.ticketId,
      closingFileId: barberActivities.closingFileId,
      createdBy: barberActivities.createdBy,
      createdAt: barberActivities.createdAt,
    })
    .from(barberActivities)
    .innerJoin(barbers, eq(barbers.id, barberActivities.barberId))
    .innerJoin(locations, eq(locations.id, barberActivities.locationId))
    .leftJoin(services, eq(services.id, barberActivities.serviceId))
    .innerJoin(paymentMethods, eq(paymentMethods.id, barberActivities.paymentMethodId))
    .where(and(...conditions))
    .orderBy(desc(barberActivities.performedAt));

  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenantId,
    barberId: r.barberId,
    barberName: `${r.firstName} ${r.lastName}`,
    locationId: r.locationId,
    locationName: r.locationName,
    serviceId: r.serviceId,
    serviceName: r.serviceName ?? r.description ?? "",
    paymentMethodId: r.paymentMethodId,
    paymentMethodName: r.paymentMethodName,
    paymentMethodFeeRate: parseFloat(r.paymentMethodFeeRate),
    customerName: r.customerName,
    priceCharged: parseFloat(r.priceCharged),
    commissionRate: parseFloat(r.commissionRate),
    commissionAmount: parseFloat(r.commissionAmount),
    performedAt: r.performedAt,
    status: r.status,
    statusReason: r.statusReason,
    warrantyOfActivityId: r.warrantyOfActivityId,
    // Imported lines carry the closing file's ticket number, not a Vender ticket.
    ticketId: r.closingFileId ? null : r.ticketId,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  }));
}

/**
 * NOTE: as with LogActivityInput, there is deliberately no `commissionRate` or
 * `paymentMethodFeeRate` field. If barberId or serviceId change the commission
 * rate is re-resolved server-side; if paymentMethodId changes the fee rate is
 * re-resolved the same way. Neither is ever accepted from the caller.
 */
export type UpdateActivityInput = Partial<{
  barberId: string;
  locationId: string;
  serviceId: string;
  paymentMethodId: string;
  customerName: string | null;
  priceCharged: number;
  performedAt: string;
}>;

export async function updateActivity(
  tenantId: string,
  id: string,
  data: UpdateActivityInput
): Promise<BarberActivityRow | null> {
  const [existing] = await db
    .select()
    .from(barberActivities)
    .where(and(eq(barberActivities.tenantId, tenantId), eq(barberActivities.id, id)))
    .limit(1);
  if (!existing) return null;

  const barberId = data.barberId ?? existing.barberId;
  const locationId = data.locationId ?? existing.locationId;
  const serviceId = data.serviceId ?? existing.serviceId;
  const paymentMethodId = data.paymentMethodId ?? existing.paymentMethodId;

  const refsChanged =
    barberId !== existing.barberId ||
    locationId !== existing.locationId ||
    serviceId !== existing.serviceId ||
    paymentMethodId !== existing.paymentMethodId;

  if (refsChanged) {
    await assertActivityRefsBelongToTenant(tenantId, barberId, locationId, serviceId, paymentMethodId);
  }

  // The rate is authoritative payout data: keep the snapshot taken at log time
  // unless the barber or the service changed, in which case re-resolve it from
  // the DB. It is never accepted from the caller.
  let commissionRate = parseFloat(existing.commissionRate);
  if (serviceId && (barberId !== existing.barberId || serviceId !== existing.serviceId)) {
    const effective = await getEffectiveCommissionRate(tenantId, barberId, serviceId);
    if (!effective) throw new BarbersError("rateUnresolved");
    commissionRate = effective.rate;
  }

  // Same snapshot discipline for the payment method's fee: keep the value taken
  // at log time unless the payment method itself changed, in which case
  // re-resolve the CURRENT fee from the DB. Never accepted from the caller, and
  // never re-read for an unchanged payment method (that would let a later fee
  // edit rewrite history on an unrelated update).
  let paymentMethodFeeRate = parseFloat(existing.paymentMethodFeeRate);
  if (paymentMethodId !== existing.paymentMethodId) {
    const resolvedFee = await getPaymentMethodFeeRate(tenantId, paymentMethodId);
    if (resolvedFee == null) throw new BarbersError("rateUnresolved");
    paymentMethodFeeRate = resolvedFee;
  }

  // Recompute commissionAmount from the (possibly updated) price and the
  // server-resolved rate, via the single canonical formula. The fee rate is
  // still snapshotted above: the settlement engine uses it for the card fee.
  const priceCharged = data.priceCharged ?? parseFloat(existing.priceCharged);
  const { ivaRate } = await getBarberSettings(tenantId);
  const commissionAmount = computeCommissionAmount(priceCharged, commissionRate, ivaRate);

  const [row] = await db
    .update(barberActivities)
    .set({
      barberId: data.barberId != null ? barberId : undefined,
      locationId: data.locationId != null ? locationId : undefined,
      serviceId: data.serviceId != null ? serviceId : undefined,
      paymentMethodId: data.paymentMethodId != null ? paymentMethodId : undefined,
      customerName: data.customerName !== undefined ? data.customerName : undefined,
      priceCharged: data.priceCharged != null ? String(data.priceCharged) : undefined,
      commissionRate: String(commissionRate),
      paymentMethodFeeRate: String(paymentMethodFeeRate),
      commissionAmount: String(commissionAmount),
      performedAt: data.performedAt ? new Date(data.performedAt) : undefined,
    })
    .where(and(eq(barberActivities.tenantId, tenantId), eq(barberActivities.id, id)))
    .returning();
  return row ?? null;
}

// ── Status: void / courtesy / warranty (spec §8.7, §8.8, §8.10) ─────────────
//
// Services are never deleted. A mistake is voided (kept, excluded from pay,
// with who/when/why), so every past payout stays explainable.

async function getActivityRow(tenantId: string, id: string): Promise<BarberActivityRow | null> {
  const [row] = await db
    .select()
    .from(barberActivities)
    .where(and(eq(barberActivities.tenantId, tenantId), eq(barberActivities.id, id)))
    .limit(1);
  return row ?? null;
}

/** The non-voided warranty redo of a service, if it has one. */
async function getActiveWarrantyOf(tenantId: string, originalId: string): Promise<BarberActivityRow | null> {
  const [row] = await db
    .select()
    .from(barberActivities)
    .where(
      and(
        eq(barberActivities.tenantId, tenantId),
        eq(barberActivities.warrantyOfActivityId, originalId),
        ne(barberActivities.status, "voided")
      )
    )
    .limit(1);
  return row ?? null;
}

/**
 * Change a service between normal ("active"), courtesy and voided. Voiding
 * requires a reason. A warranty redo can only be voided (or restored to
 * warranty), never turned into a normal or courtesy service.
 */
export async function setActivityStatus(
  tenantId: string,
  changedBy: string,
  id: string,
  status: "active" | "courtesy" | "voided",
  reason?: string | null
): Promise<{ before: BarberActivityRow; after: BarberActivityRow }> {
  const before = await getActivityRow(tenantId, id);
  if (!before) throw new BarbersError("notFound");
  const trimmed = reason?.trim() || null;
  if (status === "voided" && !trimmed) throw new BarbersError("voidReasonRequired");

  // Restoring a voided warranty redo puts it back as a warranty.
  const next = before.warrantyOfActivityId ? (status === "voided" ? "voided" : "warranty") : status;
  if (before.warrantyOfActivityId && next === "warranty" && before.status === "voided") {
    const other = await getActiveWarrantyOf(tenantId, before.warrantyOfActivityId);
    if (other) throw new BarbersError("warrantyExists");
  }
  if (!before.warrantyOfActivityId && status === "voided") {
    const redo = await getActiveWarrantyOf(tenantId, id);
    if (redo) throw new BarbersError("voidWarrantyFirst");
  }

  const [after] = await db
    .update(barberActivities)
    .set({ status: next, statusReason: trimmed, statusChangedBy: changedBy, statusChangedAt: new Date() })
    .where(and(eq(barberActivities.tenantId, tenantId), eq(barberActivities.id, id)))
    .returning();
  return { before, after };
}

/**
 * Record a warranty redo of a service (§8.8). The customer doesn't pay again.
 *
 * - Redone by the same barber: logged for the record and the worked day, but
 *   paid nothing (rate 0) — they were already paid for it once.
 * - Redone by a colleague: the colleague gets their normal commission on the
 *   original price; the settlement takes the original barber's commission
 *   back (warranty clawback) in the fortnight the redo happens.
 */
export async function logWarrantyRedo(
  tenantId: string,
  createdBy: string,
  originalId: string,
  correctorBarberId: string,
  reason?: string | null
): Promise<BarberActivityRow> {
  const original = await getActivityRow(tenantId, originalId);
  if (!original) throw new BarbersError("notFound");
  if (original.status === "voided" || original.status === "warranty") {
    throw new BarbersError("warrantyNotAllowed");
  }
  if (await getActiveWarrantyOf(tenantId, originalId)) throw new BarbersError("warrantyExists");

  const sameBarber = correctorBarberId === original.barberId;
  const [corrector] = await db
    .select({ id: barbers.id })
    .from(barbers)
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, correctorBarberId)))
    .limit(1);
  if (!corrector) throw new BarbersError("notFound");

  let commissionRate = 0;
  if (!sameBarber) {
    if (original.serviceId) {
      const effective = await getEffectiveCommissionRate(tenantId, correctorBarberId, original.serviceId);
      if (!effective) throw new BarbersError("rateUnresolved");
      commissionRate = effective.rate;
    } else {
      // Imported line (no catalog service): the corrector's fixed rate if they
      // have one, else the rate the original line was paid at.
      const [c] = await db
        .select({ fixed: barbers.fixedCommissionRate })
        .from(barbers)
        .where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, correctorBarberId)))
        .limit(1);
      commissionRate = c?.fixed != null ? Number(c.fixed) : Number(original.commissionRate);
    }
  }
  const priceCharged = parseFloat(original.priceCharged);
  const { ivaRate } = await getBarberSettings(tenantId);
  const now = new Date();

  const [row] = await db
    .insert(barberActivities)
    .values({
      id: crypto.randomUUID(),
      tenantId,
      barberId: correctorBarberId,
      locationId: original.locationId,
      serviceId: original.serviceId,
      description: original.description,
      paymentMethodId: original.paymentMethodId,
      customerName: original.customerName,
      priceCharged: original.priceCharged,
      commissionRate: String(commissionRate),
      paymentMethodFeeRate: "0", // the customer doesn't pay again
      commissionAmount: String(computeCommissionAmount(priceCharged, commissionRate, ivaRate)),
      performedAt: now,
      status: "warranty",
      statusReason: reason?.trim() || null,
      statusChangedBy: createdBy,
      statusChangedAt: now,
      warrantyOfActivityId: original.id,
      createdBy,
    })
    .returning();
  return row;
}

/** The location a service was performed at (for location-limited people), or null. */
export async function getActivityLocationId(tenantId: string, id: string): Promise<string | null> {
  const [row] = await db
    .select({ locationId: barberActivities.locationId })
    .from(barberActivities)
    .where(and(eq(barberActivities.tenantId, tenantId), eq(barberActivities.id, id)))
    .limit(1);
  return row?.locationId ?? null;
}
