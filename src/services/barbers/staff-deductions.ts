import { and, eq, getTableColumns, gte, isNull, lte, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Decimal from "decimal.js";
import { db } from "@/db";
import { barberActivities, barberStaffDeductionsApplied, barbers, barberVouchers, productSales, products } from "@/db/schema";

const serviceOnCredit = alias(barberActivities, "service_on_credit");
import { matchPerson } from "@/lib/barbers/closing-import/normalize";
import { fortnightKey, type Fortnight } from "@/lib/barbers/settlement";
import { BarbersError } from "@/lib/barbers/errors";
import { getCashDifferences } from "./cash-shortfalls";

/**
 * The deductions account of staff people (cashiers, admin people: barbers.kind
 * = "staff"), NOURA Dec 2026: their vales, products and services on credit
 * and the shortfalls an admin decided to charge them, with no commission or
 * IVA, as a report to apply to their pay or salary outside the system. An
 * admin marks each person's fortnight as applied.
 */

export type StaffDeductionItem = {
  kind: "vale" | "serviceReceived" | "productCredit" | "shortfall";
  date: string;
  description: string;
  amount: number;
};

export type StaffDeductionAccount = {
  barberId: string;
  name: string;
  items: StaffDeductionItem[];
  total: number;
  applied: { amount: number; note: string | null; appliedBy: string; appliedAt: Date } | null;
};

export async function getStaffDeductions(tenantId: string, fortnight: Fortnight): Promise<StaffDeductionAccount[]> {
  const { from, to } = fortnight;
  const staff = await db
    .select({ id: barbers.id, firstName: barbers.firstName, lastName: barbers.lastName, aliases: barbers.aliases })
    .from(barbers)
    .where(and(eq(barbers.tenantId, tenantId), eq(barbers.kind, "staff")));
  if (staff.length === 0) return [];
  const ids = new Set(staff.map((s) => s.id));

  const [vales, credit, cash, applied] = await Promise.all([
    db
      .select(getTableColumns(barberVouchers))
      .from(barberVouchers)
      .leftJoin(serviceOnCredit, eq(serviceOnCredit.id, barberVouchers.activityId))
      .where(
        and(
          eq(barberVouchers.tenantId, tenantId),
          gte(barberVouchers.issuedDate, from),
          lte(barberVouchers.issuedDate, to),
          or(isNull(barberVouchers.activityId), ne(serviceOnCredit.status, "voided"))
        )
      ),
    db
      .select({ s: productSales, productName: products.name })
      .from(productSales)
      .leftJoin(products, eq(products.id, productSales.productId))
      .where(and(eq(productSales.tenantId, tenantId), gte(productSales.saleDate, from), lte(productSales.saleDate, to))),
    getCashDifferences(tenantId, from, to),
    db
      .select()
      .from(barberStaffDeductionsApplied)
      .where(and(eq(barberStaffDeductionsApplied.tenantId, tenantId), eq(barberStaffDeductionsApplied.period, fortnightKey(fortnight)))),
  ]);

  const items = new Map<string, StaffDeductionItem[]>(staff.map((s) => [s.id, []]));
  for (const v of vales) {
    if (!ids.has(v.barberId)) continue;
    items.get(v.barberId)!.push({
      kind: v.category === "service_received" ? "serviceReceived" : "vale",
      date: v.issuedDate,
      description: v.note ?? "",
      amount: Number(v.amount),
    });
  }
  for (const { s, productName } of credit) {
    if (!ids.has(s.barberId)) continue;
    const name = productName ?? s.description ?? "";
    items.get(s.barberId)!.push({ kind: "productCredit", date: s.saleDate, description: s.quantity > 1 ? `${name} × ${s.quantity}` : name, amount: Number(s.totalAmount) });
  }
  // Shortfalls an admin decided to charge, matched to the staff person by name or alias.
  const candidates = staff.map((s) => ({ id: s.id, names: [`${s.firstName} ${s.lastName}`, ...s.aliases], firstNames: [s.firstName] }));
  for (const r of cash.rows) {
    if (r.difference <= 0 || r.decision !== "charge") continue;
    const who = matchPerson(r.cashier, candidates);
    if (!who) continue;
    items.get(who)!.push({ kind: "shortfall", date: r.date, description: r.note ?? "", amount: r.difference });
  }

  const appliedBy = new Map(applied.map((a) => [a.barberId, a]));
  return staff
    .map((s) => {
      const list = items.get(s.id)!.sort((a, b) => a.date.localeCompare(b.date));
      const a = appliedBy.get(s.id);
      return {
        barberId: s.id,
        name: `${s.firstName} ${s.lastName}`.trim(),
        items: list,
        total: list.reduce((acc, i) => acc.plus(i.amount), new Decimal(0)).toNumber(),
        applied: a ? { amount: Number(a.amount), note: a.note, appliedBy: a.appliedBy, appliedAt: a.appliedAt } : null,
      };
    })
    .filter((a) => a.items.length > 0 || a.applied)
    .sort((x, y) => x.name.localeCompare(y.name));
}

/** Mark a staff person's fortnight as applied to their pay (or undo it). */
export async function setStaffDeductionsApplied(
  tenantId: string,
  userId: string,
  fortnight: Fortnight,
  barberId: string,
  applied: boolean,
  note?: string | null
): Promise<{ amount: number }> {
  const accounts = await getStaffDeductions(tenantId, fortnight);
  const account = accounts.find((a) => a.barberId === barberId);
  if (!account) throw new BarbersError("notFound");
  const period = fortnightKey(fortnight);
  const where = and(
    eq(barberStaffDeductionsApplied.tenantId, tenantId),
    eq(barberStaffDeductionsApplied.barberId, barberId),
    eq(barberStaffDeductionsApplied.period, period)
  );
  if (!applied) {
    await db.delete(barberStaffDeductionsApplied).where(where);
    return { amount: account.total };
  }
  const values = { amount: String(account.total), note: note?.trim() || null, appliedBy: userId, appliedAt: new Date() };
  await db
    .insert(barberStaffDeductionsApplied)
    .values({ tenantId, barberId, period, ...values })
    .onConflictDoUpdate({ target: [barberStaffDeductionsApplied.tenantId, barberStaffDeductionsApplied.barberId, barberStaffDeductionsApplied.period], set: values });
  return { amount: account.total };
}
