import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  barberActivities,
  barberClients,
  barbers,
  barberTicketPayments,
  barberTicketReceipts,
  barberTips,
  locations,
  paymentMethods,
  productCustomerSales,
  services,
} from "@/db/schema";
import { buildTicketReceipt, receiptNumber, type TicketReceiptView } from "@/lib/barbers/ticket-receipt";
import { BarbersError } from "@/lib/barbers/errors";

/**
 * Customer receipts of Vender tickets (master spec §11). A ticket's rows are
 * found by ticket_id (services, product sales, payments, tips). The number is
 * given the first time the receipt is opened: max + 1 per tenant, with a
 * unique index so two people opening receipts at once can't share one.
 */

export type TicketReceipt = TicketReceiptView & {
  ticketId: string;
  number: string;
  printCount: number;
  date: Date;
  locationName: string | null;
  barberName: string | null;
  client: { name: string; phone: string | null; email: string | null } | null;
  customerName: string | null;
};

async function ensureNumber(tenantId: string, ticketId: string, userId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await db
      .select()
      .from(barberTicketReceipts)
      .where(and(eq(barberTicketReceipts.tenantId, tenantId), eq(barberTicketReceipts.ticketId, ticketId)))
      .limit(1);
    if (existing) return existing;
    try {
      await db.execute(sql`
        insert into barber_ticket_receipts (id, tenant_id, ticket_id, number, created_by)
        select ${crypto.randomUUID()}, ${tenantId}, ${ticketId}, coalesce(max(number), 0) + 1, ${userId}
        from barber_ticket_receipts where tenant_id = ${tenantId}
        on conflict do nothing`);
    } catch {
      // Someone took that number at the same moment: try again.
    }
  }
  throw new BarbersError("notFound");
}

export async function getTicketReceipt(tenantId: string, ticketId: string, userId: string): Promise<TicketReceipt> {
  const [acts, sales, pays, tips] = await Promise.all([
    db
      .select({
        name: services.name,
        description: barberActivities.description,
        priceCharged: barberActivities.priceCharged,
        listPrice: barberActivities.listPrice,
        status: barberActivities.status,
        performedAt: barberActivities.performedAt,
        locationId: barberActivities.locationId,
        barberId: barberActivities.barberId,
        clientId: barberActivities.clientId,
        customerName: barberActivities.customerName,
      })
      .from(barberActivities)
      .leftJoin(services, eq(services.id, barberActivities.serviceId))
      .where(and(eq(barberActivities.tenantId, tenantId), eq(barberActivities.ticketId, ticketId))),
    db
      .select()
      .from(productCustomerSales)
      .where(and(eq(productCustomerSales.tenantId, tenantId), eq(productCustomerSales.ticketId, ticketId))),
    db
      .select({ method: paymentMethods.name, amount: barberTicketPayments.amount })
      .from(barberTicketPayments)
      .innerJoin(paymentMethods, eq(paymentMethods.id, barberTicketPayments.paymentMethodId))
      .where(and(eq(barberTicketPayments.tenantId, tenantId), eq(barberTicketPayments.ticketId, ticketId))),
    db
      .select({ amount: barberTips.amount })
      .from(barberTips)
      .where(and(eq(barberTips.tenantId, tenantId), eq(barberTips.ticketId, ticketId))),
  ]);
  if (acts.length === 0 && sales.length === 0) throw new BarbersError("notFound");

  const first = acts[0];
  const locationId = first?.locationId ?? sales[0]?.locationId ?? null;
  const barberId = first?.barberId ?? sales[0]?.barberId ?? null;
  const clientId = first?.clientId ?? sales[0]?.clientId ?? null;
  const [loc, person, client, receipt] = await Promise.all([
    locationId ? db.select({ name: locations.name }).from(locations).where(and(eq(locations.tenantId, tenantId), eq(locations.id, locationId))).limit(1) : [],
    barberId ? db.select({ firstName: barbers.firstName, lastName: barbers.lastName }).from(barbers).where(and(eq(barbers.tenantId, tenantId), eq(barbers.id, barberId))).limit(1) : [],
    clientId
      ? db.select({ name: barberClients.fullName, phone: barberClients.phone, email: barberClients.email }).from(barberClients).where(and(eq(barberClients.tenantId, tenantId), eq(barberClients.id, clientId))).limit(1)
      : [],
    ensureNumber(tenantId, ticketId, userId),
  ]);

  const view = buildTicketReceipt({
    services: acts.map((a) => ({ name: a.name ?? a.description ?? "", priceCharged: Number(a.priceCharged), listPrice: a.listPrice != null ? Number(a.listPrice) : null, status: a.status })),
    products: sales.map((s) => ({ name: s.productName, quantity: s.quantity, unitPrice: Number(s.unitPrice), ivaAmount: Number(s.ivaAmount), total: Number(s.total) })),
    payments: pays.map((p) => ({ method: p.method, amount: Number(p.amount) })),
    tips: tips.map((t) => Number(t.amount)),
  });
  return {
    ...view,
    ticketId,
    number: receiptNumber(receipt.number),
    printCount: receipt.printCount,
    date: first?.performedAt ?? sales[0].createdAt,
    locationName: loc[0]?.name ?? null,
    barberName: person[0] ? `${person[0].firstName} ${person[0].lastName}`.trim() : null,
    client: client[0] ?? null,
    customerName: first?.customerName ?? sales[0]?.note ?? null,
  };
}

/** One more print: returns how many there were before (0 = this is the original). */
export async function recordReceiptPrint(tenantId: string, ticketId: string): Promise<number> {
  const [row] = await db
    .update(barberTicketReceipts)
    .set({ printCount: sql`${barberTicketReceipts.printCount} + 1`, lastPrintedAt: new Date() })
    .where(and(eq(barberTicketReceipts.tenantId, tenantId), eq(barberTicketReceipts.ticketId, ticketId)))
    .returning({ printCount: barberTicketReceipts.printCount });
  if (!row) throw new BarbersError("notFound");
  return row.printCount - 1;
}
