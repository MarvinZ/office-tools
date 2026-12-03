import { and, eq, gte, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  barberActivities, barberCashShifts, barberClosingFiles, barbers, barberSettings, barberTicketPayments, paymentMethods,
} from "@/db/schema";
import { businessDateOf, endOfBusinessDay, startOfBusinessDay, todayBusinessDate } from "@/lib/barbers/dates";
import { runClosingChecks, type ClosingCheck, type ClosingFacts } from "@/lib/barbers/closing-checks";
import { paymentMethodCodeOfName } from "@/lib/barbers/closing-import/normalize";
import { scopeRateOn } from "@/lib/barbers/rate-schedule";
import type { Fortnight } from "@/lib/barbers/settlement";
import { loadRateContexts } from "./rate-changes";
import type { FortnightSettlements } from "./settlements";

/**
 * Gathers what lib/barbers/closing-checks.ts needs for one fortnight: the
 * settlement figures, which days have a daily closing (imported file or
 * register shifts), whether each imported file still has all its lines, and
 * lines with a pending method, a rate other than a fixed one, or a stale fee.
 */
export async function getClosingChecks(tenantId: string, fortnight: Fortnight, settlements: FortnightSettlements): Promise<ClosingCheck[]> {
  const today = todayBusinessDate();
  const last = fortnight.to < today ? fortnight.to : today;
  const days: string[] = [];
  for (let d = fortnight.from; d <= last; d = nextDay(d)) days.push(d);
  const inPeriod = and(
    eq(barberActivities.tenantId, tenantId),
    gte(barberActivities.performedAt, startOfBusinessDay(fortnight.from)),
    lte(barberActivities.performedAt, endOfBusinessDay(fortnight.to)),
    ne(barberActivities.status, "voided")
  );

  const [[settings], files, shifts, methods, imported] = await Promise.all([
    db.select({ closedWeekdays: barberSettings.closedWeekdays }).from(barberSettings).where(eq(barberSettings.tenantId, tenantId)),
    db
      .select({
        id: barberClosingFiles.id,
        date: barberClosingFiles.businessDate,
        fileName: barberClosingFiles.fileName,
        summary: barberClosingFiles.summary,
      })
      .from(barberClosingFiles)
      .where(
        and(
          eq(barberClosingFiles.tenantId, tenantId),
          eq(barberClosingFiles.status, "imported"),
          gte(barberClosingFiles.businessDate, fortnight.from),
          lte(barberClosingFiles.businessDate, fortnight.to)
        )
      ),
    db
      .select({ date: barberCashShifts.businessDate, status: barberCashShifts.status, n: sql<string>`count(*)` })
      .from(barberCashShifts)
      .where(
        and(
          eq(barberCashShifts.tenantId, tenantId),
          gte(barberCashShifts.businessDate, fortnight.from),
          lte(barberCashShifts.businessDate, fortnight.to)
        )
      )
      .groupBy(barberCashShifts.businessDate, barberCashShifts.status),
    db.select().from(paymentMethods).where(eq(paymentMethods.tenantId, tenantId)),
    // Imported lines of people who may have a fixed rate (checked below).
    db
      .select({
        barberId: barberActivities.barberId,
        firstName: barbers.firstName,
        lastName: barbers.lastName,
        rate: barberActivities.commissionRate,
        performedAt: barberActivities.performedAt,
      })
      .from(barberActivities)
      .innerJoin(barbers, eq(barbers.id, barberActivities.barberId))
      .where(and(inPeriod, isNotNull(barberActivities.closingFileId), ne(barberActivities.status, "warranty"))),
  ]);

  // Lines each imported file has in the system now (any status: a void is still its line).
  const lineCounts = files.length
    ? await db
        .select({ fileId: barberActivities.closingFileId, n: sql<string>`count(*)` })
        .from(barberActivities)
        .where(and(eq(barberActivities.tenantId, tenantId), inArray(barberActivities.closingFileId, files.map((f) => f.id))))
        .groupBy(barberActivities.closingFileId)
    : [];
  const linesByFile = new Map(lineCounts.map((c) => [c.fileId, Number(c.n)]));

  // ── Coverage per day ──
  const coverage = new Map<string, ClosingFacts["coverage"][number]>();
  const at = (date: string) => {
    const c = coverage.get(date) ?? { date, importedFile: false, closedShifts: 0, openShifts: 0 };
    coverage.set(date, c);
    return c;
  };
  for (const f of files) at(f.date).importedFile = true;
  for (const s of shifts) {
    if (s.status === "open") at(s.date).openShifts += Number(s.n);
    else at(s.date).closedShifts += Number(s.n);
  }

  // ── Pending payment method ──
  const pendingIds = methods.filter((m) => paymentMethodCodeOfName(m.name) === "PENDIENTE").map((m) => m.id);
  const pending = pendingIds.length
    ? await db
        .select({ at: barberActivities.performedAt, firstName: barbers.firstName, lastName: barbers.lastName, amount: barberActivities.priceCharged })
        .from(barberActivities)
        .innerJoin(barbers, eq(barbers.id, barberActivities.barberId))
        .where(and(inPeriod, inArray(barberActivities.paymentMethodId, pendingIds)))
    : [];

  // ── Fixed rates: every imported line at the rate in force on its date ──
  const contexts = await loadRateContexts(tenantId, [...new Set(imported.map((l) => l.barberId))]);
  const rateCounts = new Map<string, { barberName: string; fixed: number; count: number }>();
  for (const l of imported) {
    const ctx = contexts.get(l.barberId);
    if (!ctx) continue;
    const fixed = scopeRateOn(ctx.changes, null, businessDateOf(l.performedAt), ctx.baselines.fixed);
    if (fixed == null || Math.abs(fixed - Number(l.rate)) < 1e-9) continue;
    const key = `${l.barberId}|${fixed}`;
    const e = rateCounts.get(key) ?? { barberName: `${l.firstName} ${l.lastName}`, fixed, count: 0 };
    e.count++;
    rateCounts.set(key, e);
  }

  // ── Fee snapshots that aren't the method's current fee (split tickets carry a blend) ──
  const fees = await db
    .select({
      methodName: paymentMethods.name,
      lineFee: barberActivities.paymentMethodFeeRate,
      methodFee: paymentMethods.feeRate,
      n: sql<string>`count(*)`,
    })
    .from(barberActivities)
    .innerJoin(paymentMethods, eq(paymentMethods.id, barberActivities.paymentMethodId))
    .where(
      and(
        inPeriod,
        eq(barberActivities.status, "active"),
        sql`${barberActivities.paymentMethodFeeRate} <> ${paymentMethods.feeRate}`,
        sql`not exists (select 1 from ${barberTicketPayments} p where p.tenant_id = ${tenantId} and p.ticket_id = ${barberActivities.ticketId} group by p.ticket_id having count(*) > 1)`
      )
    )
    .groupBy(paymentMethods.name, barberActivities.paymentMethodFeeRate, paymentMethods.feeRate);

  const { rows, totals } = settlements;
  return runClosingChecks({
    days,
    closedWeekdays: settings?.closedWeekdays ?? [],
    rows: rows.map((r) => ({
      barberName: r.barberName,
      net: r.net,
      netBillable: r.netBillable,
      ivaPaid: r.ivaPaid,
      invoice: r.invoice,
      nonInvoiced: r.nonInvoiced,
      transfer: r.transfer,
      shortfall: r.shortfall,
    })),
    totals: {
      net: totals.net,
      netBillable: totals.netBillable,
      ivaPaid: totals.ivaPaid,
      invoice: totals.invoice,
      nonInvoiced: totals.nonInvoiced,
      transfer: totals.transfer,
      shortfall: totals.shortfall,
    },
    coverage: [...coverage.values()],
    files: files.map((f) => {
      const summary = (f.summary ?? {}) as { counts?: { services?: number }; warnings?: { code: string }[] };
      return {
        date: f.date,
        fileName: f.fileName,
        linesNow: linesByFile.get(f.id) ?? 0,
        linesImported: summary.counts?.services ?? linesByFile.get(f.id) ?? 0,
        warnings: (summary.warnings ?? []).map((w) => w.code),
      };
    }),
    pendingMethodLines: pending.map((p) => ({ date: businessDateOf(p.at), barberName: `${p.firstName} ${p.lastName}`, amount: Number(p.amount) })),
    rateMismatches: [...rateCounts.values()],
    feeMismatches: fees.map((f) => ({ methodName: f.methodName, lineFee: Number(f.lineFee), methodFee: Number(f.methodFee), count: Number(f.n) })),
  });
}

function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
