import Decimal from "decimal.js";
import { scaledPayments } from "./payments";

/**
 * "Reporte de ventas" for any date range (master spec §16, Dec 2026). Pure:
 * the service loads the rows, this adds them up. Sales = what customers paid,
 * IVA included (active services + products), the same rule as the panel.
 * Per payment method it follows the register: tickets with payment rows
 * (split payments) count what was paid with each method, scaled down if lines
 * were voided since; the rest count the line's own method.
 */

export type SalesReportService = {
  date: string;
  barberName: string;
  serviceName: string;
  paymentMethodId: string;
  ticketId: string | null;
  price: number;
  discount: number; // list price − charged, 0 when none
  status: string;
};
export type SalesReportProduct = { date: string; productName: string; quantity: number; total: number; paymentMethodId: string | null; ticketId: string | null };
export type SalesReportPayment = { ticketId: string; paymentMethodId: string; amount: number };
export type SalesReportVale = { date: string; personName: string; amount: number; category: string };

export type SalesReport = {
  totals: { services: number; serviceCount: number; products: number; productUnits: number; total: number; discounts: number; vales: number };
  byDay: { date: string; services: number; products: number; total: number }[];
  byMethod: { paymentMethodId: string | null; amount: number }[];
  byProfessional: { name: string; count: number; amount: number; discounts: number }[];
  byService: { name: string; count: number; amount: number }[];
  byProduct: { name: string; units: number; amount: number }[];
  vales: { name: string; count: number; amount: number }[];
};

const D = (v: Decimal.Value) => new Decimal(v);
const n2 = (d: Decimal) => d.toDecimalPlaces(2).toNumber();

function bump<K>(map: Map<K, Decimal>, key: K, amount: Decimal.Value) {
  map.set(key, (map.get(key) ?? D(0)).plus(amount));
}

export function buildSalesReport(input: {
  services: SalesReportService[];
  products: SalesReportProduct[];
  payments: SalesReportPayment[];
  vales: SalesReportVale[];
}): SalesReport {
  const services = input.services.filter((s) => s.status === "active");
  const days = new Map<string, { services: Decimal; products: Decimal }>();
  const day = (d: string) => days.get(d) ?? (days.set(d, { services: D(0), products: D(0) }), days.get(d)!);
  const methods = new Map<string | null, Decimal>();
  const pros = new Map<string, { count: number; amount: Decimal; discounts: Decimal }>();
  const svcs = new Map<string, { count: number; amount: Decimal }>();
  const prods = new Map<string, { units: number; amount: Decimal }>();

  const paid = new Map<string, SalesReportPayment[]>();
  for (const p of input.payments) paid.set(p.ticketId, [...(paid.get(p.ticketId) ?? []), p]);
  const stillCharged = new Map<string, Decimal>();

  let serviceTotal = D(0);
  let discounts = D(0);
  for (const s of services) {
    serviceTotal = serviceTotal.plus(s.price);
    discounts = discounts.plus(s.discount);
    const d = day(s.date);
    d.services = d.services.plus(s.price);
    const p = pros.get(s.barberName) ?? { count: 0, amount: D(0), discounts: D(0) };
    pros.set(s.barberName, { count: p.count + 1, amount: p.amount.plus(s.price), discounts: p.discounts.plus(s.discount) });
    const v = svcs.get(s.serviceName) ?? { count: 0, amount: D(0) };
    svcs.set(s.serviceName, { count: v.count + 1, amount: v.amount.plus(s.price) });
    if (s.ticketId && paid.has(s.ticketId)) bump(stillCharged, s.ticketId, s.price);
    else bump(methods, s.paymentMethodId, s.price);
  }
  let productTotal = D(0);
  let units = 0;
  for (const p of input.products) {
    productTotal = productTotal.plus(p.total);
    units += p.quantity;
    const d = day(p.date);
    d.products = d.products.plus(p.total);
    const v = prods.get(p.productName) ?? { units: 0, amount: D(0) };
    prods.set(p.productName, { units: v.units + p.quantity, amount: v.amount.plus(p.total) });
    if (p.ticketId && paid.has(p.ticketId)) bump(stillCharged, p.ticketId, p.total);
    else bump(methods, p.paymentMethodId, p.total);
  }
  for (const [ticketId, pays] of paid) {
    if (!stillCharged.has(ticketId)) continue; // a ticket outside the range/filter
    for (const p of scaledPayments(pays, stillCharged.get(ticketId)!)) bump(methods, p.paymentMethodId, p.amount);
  }

  const vales = new Map<string, { count: number; amount: Decimal }>();
  let valeTotal = D(0);
  for (const v of input.vales) {
    valeTotal = valeTotal.plus(v.amount);
    const x = vales.get(v.personName) ?? { count: 0, amount: D(0) };
    vales.set(v.personName, { count: x.count + 1, amount: x.amount.plus(v.amount) });
  }

  const byAmount = <T extends { amount: number }>(a: T, b: T) => b.amount - a.amount;
  return {
    totals: {
      services: n2(serviceTotal),
      serviceCount: services.length,
      products: n2(productTotal),
      productUnits: units,
      total: n2(serviceTotal.plus(productTotal)),
      discounts: n2(discounts),
      vales: n2(valeTotal),
    },
    byDay: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => ({ date, services: n2(d.services), products: n2(d.products), total: n2(d.services.plus(d.products)) })),
    byMethod: [...methods.entries()].map(([paymentMethodId, a]) => ({ paymentMethodId, amount: n2(a) })).filter((m) => m.amount !== 0).sort(byAmount),
    byProfessional: [...pros.entries()].map(([name, p]) => ({ name, count: p.count, amount: n2(p.amount), discounts: n2(p.discounts) })).sort(byAmount),
    byService: [...svcs.entries()].map(([name, s]) => ({ name, count: s.count, amount: n2(s.amount) })).sort(byAmount),
    byProduct: [...prods.entries()].map(([name, p]) => ({ name, units: p.units, amount: n2(p.amount) })).sort(byAmount),
    vales: [...vales.entries()].map(([name, v]) => ({ name, count: v.count, amount: n2(v.amount) })).sort(byAmount),
  };
}
