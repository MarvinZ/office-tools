import { and, eq, gte, inArray, lte, or, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { barberActivities, barbers, barberTicketPayments, barberVouchers, paymentMethods, productCustomerSales, services } from "@/db/schema";
import { businessDateOf, endOfBusinessDay, startOfBusinessDay } from "@/lib/barbers/dates";
import { buildSalesReport, type SalesReport } from "@/lib/barbers/sales-report";

export type SalesReportFilter = { from: string; to: string; locationId: string | null };

/**
 * Loads a range's sales, payments and vales for the sales report (master spec
 * §16). The adding up is in lib/barbers/sales-report.ts. Vales have no
 * location, so they're for the whole business; vales of voided services are
 * left out (as everywhere).
 */
export async function getSalesReport(tenantId: string, f: SalesReportFilter): Promise<SalesReport & { methodNames: Record<string, string> }> {
  const svcConds = [
    eq(barberActivities.tenantId, tenantId),
    gte(barberActivities.performedAt, startOfBusinessDay(f.from)),
    lte(barberActivities.performedAt, endOfBusinessDay(f.to)),
  ];
  if (f.locationId) svcConds.push(eq(barberActivities.locationId, f.locationId));
  const prodConds = [eq(productCustomerSales.tenantId, tenantId), gte(productCustomerSales.saleDate, f.from), lte(productCustomerSales.saleDate, f.to)];
  if (f.locationId) prodConds.push(eq(productCustomerSales.locationId, f.locationId));

  const [svc, prod, vales, methods] = await Promise.all([
    db
      .select({
        performedAt: barberActivities.performedAt,
        firstName: barbers.firstName,
        lastName: barbers.lastName,
        serviceName: services.name,
        description: barberActivities.description,
        paymentMethodId: barberActivities.paymentMethodId,
        ticketId: barberActivities.ticketId,
        closingFileId: barberActivities.closingFileId,
        price: barberActivities.priceCharged,
        listPrice: barberActivities.listPrice,
        status: barberActivities.status,
      })
      .from(barberActivities)
      .innerJoin(barbers, eq(barbers.id, barberActivities.barberId))
      .leftJoin(services, eq(services.id, barberActivities.serviceId))
      .where(and(...svcConds)),
    db.select().from(productCustomerSales).where(and(...prodConds)),
    db
      .select({ issuedDate: barberVouchers.issuedDate, amount: barberVouchers.amount, category: barberVouchers.category, firstName: barbers.firstName, lastName: barbers.lastName })
      .from(barberVouchers)
      .innerJoin(barbers, eq(barbers.id, barberVouchers.barberId))
      .leftJoin(barberActivities, eq(barberActivities.id, barberVouchers.activityId))
      .where(
        and(
          eq(barberVouchers.tenantId, tenantId),
          gte(barberVouchers.issuedDate, f.from),
          lte(barberVouchers.issuedDate, f.to),
          or(isNull(barberVouchers.activityId), ne(barberActivities.status, "voided"))
        )
      ),
    db.select({ id: paymentMethods.id, name: paymentMethods.name }).from(paymentMethods).where(eq(paymentMethods.tenantId, tenantId)),
  ]);

  // Imported lines carry the closing's ticket number, not a Vender ticket: no payment rows.
  const ticketIds = [
    ...new Set([...svc.filter((s) => !s.closingFileId).map((s) => s.ticketId), ...prod.map((p) => p.ticketId)].filter((t): t is string => !!t)),
  ];
  const pays = ticketIds.length
    ? await db
        .select({ ticketId: barberTicketPayments.ticketId, paymentMethodId: barberTicketPayments.paymentMethodId, amount: barberTicketPayments.amount })
        .from(barberTicketPayments)
        .where(and(eq(barberTicketPayments.tenantId, tenantId), inArray(barberTicketPayments.ticketId, ticketIds)))
    : [];

  const report = buildSalesReport({
    services: svc.map((s) => ({
      date: businessDateOf(s.performedAt),
      barberName: `${s.firstName} ${s.lastName}`.trim(),
      serviceName: s.serviceName ?? s.description ?? "—",
      paymentMethodId: s.paymentMethodId,
      ticketId: s.closingFileId ? null : s.ticketId,
      price: Number(s.price),
      discount: s.listPrice != null ? Math.max(0, Number(s.listPrice) - Number(s.price)) : 0,
      status: s.status,
    })),
    products: prod.map((p) => ({ date: p.saleDate, productName: p.productName, quantity: p.quantity, total: Number(p.total), paymentMethodId: p.paymentMethodId, ticketId: p.ticketId })),
    payments: pays.map((p) => ({ ticketId: p.ticketId, paymentMethodId: p.paymentMethodId, amount: Number(p.amount) })),
    vales: vales.map((v) => ({ date: v.issuedDate, personName: `${v.firstName} ${v.lastName}`.trim(), amount: Number(v.amount), category: v.category })),
  });
  return { ...report, methodNames: Object.fromEntries(methods.map((m) => [m.id, m.name])) };
}
