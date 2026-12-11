import { and, eq, inArray } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { barberActivities, barberAppointments, barbers, barberTicketPayments, barberTips, barberVouchers, locationServices, paymentMethods, productCustomerSales, services } from "@/db/schema";
import { discountProblem, lineDiscount } from "@/lib/barbers/discounts";
import { getBarberSettings } from "./settings";
import { CHARGEABLE } from "@/lib/barbers/agenda";
import { stockDeltaStatements } from "./inventory";
import { methodKind } from "@/lib/barbers/cash-register";
import { prepareActivityBatch } from "./activities";
import { prepareCustomerSale } from "./product-commissions";
import { resolveTicketClient } from "./clients";
import { getActiveShiftId } from "./cash-register";
import { businessDateOf } from "@/lib/barbers/dates";
import { BarbersError } from "@/lib/barbers/errors";
import { splitPayment } from "@/lib/barbers/payments";

/**
 * One ticket that charges services and products together (Brayan, Nov 2026:
 * "cobrar producto y servicios en la misma factura"). Everything is validated
 * first, then written in ONE db.batch, so a ticket is saved whole or not at
 * all. Services and product sales share a ticket id; product commissions are
 * still paid in the product closing, never in the service settlement.
 *
 * Payment: one method, or several that add up to the ticket's total (split,
 * NOURA Módulo 1 §5). Lines carry the method paid the most and a blended fee
 * rate, so the card fee only falls on the card part; barber_ticket_payments
 * keeps each method's amount for the register.
 */

export type TicketInput = {
  barberId: string; // who did the services; default earner of product commissions
  locationId: string;
  paymentMethodId: string;
  /** Split payment: several methods adding up to the total. Omitted = all with paymentMethodId. */
  payments?: { paymentMethodId: string; amount: number }[];
  clientId?: string | null; // a client record (barber_clients)
  /**
   * Service on credit to a colleague (NOURA, Dec 2026): who received it.
   * The performer is paid as usual; the receiver gets the full price as a
   * deduction (barber_vouchers, category service_received, linked to each
   * line). No money comes in: it's charged to a credit payment method.
   */
  creditTo?: string | null;
  /** Charged from an agenda appointment (Agenda §8): it becomes "charged" in the same batch. */
  appointmentId?: string | null;
  customerName?: string;
  performedAt?: string; // ISO datetime; defaults to now
  services: { serviceId: string; priceCharged: number }[];
  products: { productId: string; quantity: number; barberId: string | null }[]; // barberId null = no commission
  /** Why service lines are below the list price (required when any is; master spec §11). */
  discountReason?: string | null;
  /** Tip left on this ticket for the ticket's professional: a barber_tips row, outside the charged total. */
  tip?: number | null;
};

/** `isAdmin`: admins may discount beyond the cashier limit (barber_settings.max_cashier_discount_rate). */
export async function logTicket(tenantId: string, userId: string, input: TicketInput, opts: { isAdmin: boolean } = { isAdmin: false }) {
  if (input.services.length === 0 && input.products.length === 0) throw new BarbersError("emptyBatch");
  const tip = input.tip ?? 0;
  if (!Number.isFinite(tip) || tip < 0) throw new BarbersError("amountPositive");
  const ticketId = crypto.randomUUID();
  let creditReceiver: { id: string; performerName: string } | null = null;
  if (input.creditTo) {
    if (input.products.length > 0 || input.payments?.length) throw new BarbersError("creditOnlyServices");
    if (input.creditTo === input.barberId) throw new BarbersError("creditToSelf");
    const people = await db
      .select({ id: barbers.id, firstName: barbers.firstName, lastName: barbers.lastName })
      .from(barbers)
      .where(and(eq(barbers.tenantId, tenantId), inArray(barbers.id, [input.creditTo, input.barberId])));
    const receiver = people.find((p) => p.id === input.creditTo);
    const performer = people.find((p) => p.id === input.barberId);
    if (!receiver || !performer) throw new BarbersError("notFound");
    creditReceiver = { id: receiver.id, performerName: `${performer.firstName} ${performer.lastName}`.trim() };
    input = { ...input, paymentMethodId: await creditMethodId(tenantId, userId) };
  }
  if (input.appointmentId) {
    const [appointment] = await db
      .select({ status: barberAppointments.status, locationId: barberAppointments.locationId })
      .from(barberAppointments)
      .where(and(eq(barberAppointments.tenantId, tenantId), eq(barberAppointments.id, input.appointmentId)))
      .limit(1);
    if (!appointment || appointment.locationId !== input.locationId) throw new BarbersError("notFound");
    // Never charged twice (a charged appointment is final).
    if (!(CHARGEABLE as string[]).includes(appointment.status)) throw new BarbersError("appointmentNotChargeable");
  }
  const performedAt = input.performedAt ?? new Date().toISOString();
  const saleDate = businessDateOf(new Date(performedAt));
  const client = await resolveTicketClient(tenantId, input.clientId);
  const customerName = client?.fullName ?? (input.customerName?.trim() || undefined);

  const activityValues = input.services.length
    ? (
        await prepareActivityBatch(tenantId, userId, {
          barberId: input.barberId,
          locationId: input.locationId,
          paymentMethodId: input.paymentMethodId,
          customerName,
          performedAt,
          lines: input.services,
        })
      ).map((v) => ({ ...v, ticketId, clientId: client?.id ?? null }))
    : [];
  // ── Discounts: lines below this location's list price ──
  const listPrices = new Map<string, number>();
  if (activityValues.length) {
    const rows = await db
      .select({ serviceId: locationServices.serviceId, price: locationServices.price })
      .from(locationServices)
      .where(
        and(
          eq(locationServices.tenantId, tenantId),
          eq(locationServices.locationId, input.locationId),
          inArray(locationServices.serviceId, activityValues.map((a) => a.serviceId!))
        )
      );
    for (const r of rows) listPrices.set(r.serviceId, Number(r.price));
    const lines = activityValues.map((a) => ({ listPrice: listPrices.get(a.serviceId!) ?? null, priceCharged: Number(a.priceCharged) }));
    const settings = await getBarberSettings(tenantId);
    const problem = discountProblem(lines, { reason: input.discountReason, isAdmin: opts.isAdmin, maxCashierRate: settings.maxCashierDiscountRate });
    if (problem) throw new BarbersError(problem, { max: Math.round(settings.maxCashierDiscountRate * 100) });
    activityValues.forEach((a, i) => {
      if (lineDiscount(lines[i])) {
        a.listPrice = String(lines[i].listPrice);
        a.discountReason = input.discountReason!.trim();
      }
    });
  }

  const saleValues = (
    await Promise.all(
      input.products.map((p) =>
        prepareCustomerSale(tenantId, userId, {
          productId: p.productId,
          quantity: p.quantity,
          barberId: p.barberId,
          paymentMethodId: input.paymentMethodId,
          saleDate,
          note: customerName ?? null,
          ticketId,
          locationId: input.locationId,
        })
      )
    )
  ).map((v) => ({ ...v, clientId: client?.id ?? null }));

  // ── Payment ──
  const total = [...activityValues.map((a) => a.priceCharged as string), ...saleValues.map((s) => s.total as string)].reduce(
    (acc, v) => acc.plus(v),
    new Decimal(0)
  );
  const requested = input.payments?.length ? input.payments : [{ paymentMethodId: input.paymentMethodId, amount: total.toNumber() }];
  const methodIds = [...new Set(requested.map((p) => p.paymentMethodId))];
  const methods = await db
    .select({ id: paymentMethods.id, feeRate: paymentMethods.feeRate })
    .from(paymentMethods)
    .where(and(eq(paymentMethods.tenantId, tenantId), inArray(paymentMethods.id, methodIds)));
  if (methods.length !== methodIds.length) throw new BarbersError("notFound");
  const split = splitPayment(
    total,
    requested.map((p) => ({ ...p, feeRate: methods.find((m) => m.id === p.paymentMethodId)!.feeRate }))
  );
  if (!split.ok) throw new BarbersError(split.error);
  // Lines show the method paid the most; the blended rate keeps the card fee exact.
  if (split.payments.length > 1 || split.primaryMethodId !== input.paymentMethodId) {
    for (const a of activityValues) {
      a.paymentMethodId = split.primaryMethodId;
      a.paymentMethodFeeRate = split.blendedFeeRate;
    }
    for (const s of saleValues) s.paymentMethodId = split.primaryMethodId;
  }
  const cashShiftId = await getActiveShiftId(tenantId, input.locationId, saleDate);
  const paymentValues = split.payments.map((p) => ({
    id: crypto.randomUUID(),
    tenantId,
    ticketId,
    paymentMethodId: p.paymentMethodId,
    amount: p.amount,
    locationId: input.locationId,
    cashShiftId,
    createdBy: userId,
  }));

  // The receiver's deductions, one per service line, linked to it.
  const creditValues = [];
  if (creditReceiver) {
    const serviceNames = new Map(
      (
        await db
          .select({ id: services.id, name: services.name })
          .from(services)
          .where(and(eq(services.tenantId, tenantId), inArray(services.id, activityValues.map((a) => a.serviceId!).filter(Boolean))))
      ).map((s) => [s.id, s.name])
    );
    for (const a of activityValues) {
      creditValues.push({
        id: crypto.randomUUID(),
        tenantId,
        barberId: creditReceiver.id,
        amount: a.priceCharged as string,
        issuedDate: saleDate,
        note: `${serviceNames.get(a.serviceId!) ?? ""} · ${creditReceiver.performerName}`,
        category: "service_received",
        activityId: a.id as string,
        ticketId,
        createdBy: userId,
      });
    }
  }

  const statements = [
    ...(activityValues.length ? [db.insert(barberActivities).values(activityValues).returning()] : []),
    ...(saleValues.length ? [db.insert(productCustomerSales).values(saleValues).returning()] : []),
    db.insert(barberTicketPayments).values(paymentValues),
    ...(creditValues.length ? [db.insert(barberVouchers).values(creditValues)] : []),
    ...(tip > 0
      ? [
          db.insert(barberTips).values({
            id: crypto.randomUUID(),
            tenantId,
            barberId: input.barberId,
            amount: new Decimal(tip).toFixed(2),
            tipDate: saleDate,
            note: customerName ?? null,
            ticketId,
            createdBy: userId,
          }),
        ]
      : []),
    // Products sold leave the location's stock (inventory, Dec 2026).
    ...saleValues.flatMap((s) =>
      s.locationId
        ? stockDeltaStatements({ tenantId, productId: s.productId, locationId: s.locationId, delta: -s.quantity, kind: "sale", refId: s.id as string, userId })
        : []
    ),
    ...(input.appointmentId
      ? [
          db
            .update(barberAppointments)
            .set({ status: "charged", ticketId, updatedBy: userId, updatedAt: new Date() })
            .where(and(eq(barberAppointments.tenantId, tenantId), eq(barberAppointments.id, input.appointmentId))),
        ]
      : []),
  ];
  const results = (await db.batch(statements as unknown as Parameters<typeof db.batch>[0])) as unknown as unknown[][];
  const activities = (activityValues.length ? results[0] : []) as (typeof barberActivities.$inferSelect)[];
  const sales = (saleValues.length ? results[activityValues.length ? 1 : 0] : []) as (typeof productCustomerSales.$inferSelect)[];
  return { ticketId, activities, sales, split: split.payments.length > 1 };
}

/** The tenant's credit payment method ("Crédito…"), created on first use. */
async function creditMethodId(tenantId: string, userId: string): Promise<string> {
  const methods = await db.select({ id: paymentMethods.id, name: paymentMethods.name, status: paymentMethods.status }).from(paymentMethods).where(eq(paymentMethods.tenantId, tenantId));
  const existing = methods.find((m) => m.status === "active" && methodKind(m.name) === "credit");
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await db.insert(paymentMethods).values({ id, tenantId, name: "Crédito a colaborador", feeRate: "0", createdBy: userId });
  return id;
}
