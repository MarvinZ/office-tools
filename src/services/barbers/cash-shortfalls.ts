import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { barberCashShifts, barberClosingFiles, barberShortfallDecisions } from "@/db/schema";
import { normalizeText } from "@/lib/barbers/closing-import/normalize";
import type { ClosingShift } from "@/lib/barbers/closing-import/parse-cierre-general";
import { BarbersError } from "@/lib/barbers/errors";
import type { ShiftClosing } from "@/lib/barbers/cash-register";
import { listShiftDifferences } from "./cash-register";

/**
 * Cash differences per shift: from the imported daily closings (CIERRE
 * GENERAL "DIFERENCIA") and from shifts closed in the app's cash register.
 *
 * A shortfall is never charged automatically (NOURA, Dec 2026): an admin
 * decides per shift to charge it to the cashier, not charge it, or leave it
 * pending, with a note; a cashier can't decide on her own shift. Only charged
 * shortfalls count as "to deduct". Cashier pay itself is outside the system:
 * this is the report to apply it.
 */

export type ShortfallDecision = "charge" | "no_charge" | "pending";

export type CashDifferenceRow = {
  /** Identifies the shift for decisions: "shift:<id>" or "file:<id>:<shift>". */
  key: string;
  date: string;
  shift: number;
  /** Set for shifts closed in the app (links to their closing). */
  shiftId?: string;
  cashier: string;
  system: number;
  counted: number;
  difference: number; // > 0 shortfall, < 0 surplus
  decision: ShortfallDecision;
  note: string | null;
  decidedBy: string | null;
  decidedAt: Date | null;
};

export type CashierTotal = { cashier: string; shortfall: number; charged: number; pending: number; notCharged: number; surplus: number; days: number };

export type CashDifferenceReport = {
  rows: CashDifferenceRow[];
  byCashier: CashierTotal[];
  daysImported: number;
  shiftsClosed: number; // in the app
  totalShortfall: number;
  totalCharged: number;
};

export async function getCashDifferences(tenantId: string, from: string, to: string): Promise<CashDifferenceReport> {
  const [files, app] = await Promise.all([
    db
      .select({ id: barberClosingFiles.id, businessDate: barberClosingFiles.businessDate, summary: barberClosingFiles.summary })
      .from(barberClosingFiles)
      .where(
        and(
          eq(barberClosingFiles.tenantId, tenantId),
          eq(barberClosingFiles.status, "imported"),
          gte(barberClosingFiles.businessDate, from),
          lte(barberClosingFiles.businessDate, to)
        )
      )
      .orderBy(asc(barberClosingFiles.businessDate)),
    listShiftDifferences(tenantId, from, to),
  ]);

  type Base = Omit<CashDifferenceRow, "decision" | "note" | "decidedBy" | "decidedAt">;
  const base: Base[] = [];
  for (const f of files) {
    const shifts = ((f.summary ?? {}) as { shifts?: ClosingShift[] }).shifts ?? [];
    for (const s of shifts) {
      if (s.difference === 0) continue;
      base.push({ key: `file:${f.id}:${s.shift}`, date: f.businessDate, ...s });
    }
  }
  for (const s of app.rows) {
    // The difference is cash only, so show the cash line's expected and counted.
    const cash = ((s.closing as ShiftClosing | null)?.lines ?? []).filter((l) => l.kind === "cash");
    base.push({
      key: `shift:${s.id}`,
      date: s.businessDate,
      shift: s.shiftNumber,
      shiftId: s.id,
      cashier: s.cashierName,
      system: cash.reduce((n, l) => n + l.expected, 0),
      counted: cash.reduce((n, l) => n + (l.counted ?? 0), 0),
      difference: Number(s.difference ?? 0),
    });
  }
  base.sort((a, b) => (a.date === b.date ? a.shift - b.shift : a.date.localeCompare(b.date)));

  const decisions = base.length
    ? await db
        .select()
        .from(barberShortfallDecisions)
        .where(and(eq(barberShortfallDecisions.tenantId, tenantId), inArray(barberShortfallDecisions.key, base.map((r) => r.key))))
    : [];
  const byKey = new Map(decisions.map((d) => [d.key, d]));
  const rows: CashDifferenceRow[] = base.map((r) => {
    const d = byKey.get(r.key);
    return {
      ...r,
      decision: r.difference > 0 ? ((d?.decision as ShortfallDecision) ?? "pending") : "no_charge",
      note: d?.note ?? null,
      decidedBy: d?.decidedBy ?? null,
      decidedAt: d?.decidedAt ?? null,
    };
  });

  // Group cashiers by normalized name ("Lesly" / "LESLY "), showing the first spelling.
  const zero = () => new Decimal(0);
  const totals = new Map<string, { cashier: string; shortfall: Decimal; charged: Decimal; pending: Decimal; notCharged: Decimal; surplus: Decimal; dates: Set<string> }>();
  for (const r of rows) {
    const key = normalizeText(r.cashier) || "—";
    const t = totals.get(key) ?? { cashier: r.cashier || "—", shortfall: zero(), charged: zero(), pending: zero(), notCharged: zero(), surplus: zero(), dates: new Set<string>() };
    if (r.difference > 0) {
      t.shortfall = t.shortfall.plus(r.difference);
      if (r.decision === "charge") t.charged = t.charged.plus(r.difference);
      else if (r.decision === "pending") t.pending = t.pending.plus(r.difference);
      else t.notCharged = t.notCharged.plus(r.difference);
    } else t.surplus = t.surplus.plus(-r.difference);
    t.dates.add(r.date);
    totals.set(key, t);
  }
  const byCashier = [...totals.values()].map((t) => ({
    cashier: t.cashier,
    shortfall: t.shortfall.toNumber(),
    charged: t.charged.toNumber(),
    pending: t.pending.toNumber(),
    notCharged: t.notCharged.toNumber(),
    surplus: t.surplus.toNumber(),
    days: t.dates.size,
  }));
  return {
    rows,
    byCashier,
    daysImported: files.length,
    shiftsClosed: app.closedCount,
    totalShortfall: byCashier.reduce((n, c) => n + c.shortfall, 0),
    totalCharged: byCashier.reduce((n, c) => n + c.charged, 0),
  };
}

/**
 * Decide what happens with a shift's shortfall. A note is required, and the
 * person who worked the shift can't decide on it. Returns the shortfall.
 */
export async function decideShortfall(
  tenantId: string,
  userId: string,
  key: string,
  decision: ShortfallDecision,
  note: string
): Promise<{ amount: number; cashier: string; previous: ShortfallDecision }> {
  if (!["charge", "no_charge", "pending"].includes(decision)) throw new BarbersError("invalidInput");
  const text = note.trim();
  if (!text) throw new BarbersError("shortfallNoteRequired");

  let amount: number | null = null;
  let cashier = "";
  const shift = /^shift:(.+)$/.exec(key);
  const file = /^file:(.+):([12])$/.exec(key);
  if (shift) {
    const [s] = await db
      .select()
      .from(barberCashShifts)
      .where(and(eq(barberCashShifts.tenantId, tenantId), eq(barberCashShifts.id, shift[1])))
      .limit(1);
    if (!s || s.status !== "closed") throw new BarbersError("notFound");
    if (s.cashierUserId === userId) throw new BarbersError("ownShortfall");
    amount = Number(s.difference ?? 0);
    cashier = s.cashierName;
  } else if (file) {
    const [f] = await db
      .select({ summary: barberClosingFiles.summary })
      .from(barberClosingFiles)
      .where(and(eq(barberClosingFiles.tenantId, tenantId), eq(barberClosingFiles.id, file[1])))
      .limit(1);
    const s = ((f?.summary ?? {}) as { shifts?: ClosingShift[] }).shifts?.find((x) => x.shift === Number(file[2]));
    if (!s) throw new BarbersError("notFound");
    amount = s.difference;
    cashier = s.cashier;
  } else {
    throw new BarbersError("invalidInput");
  }
  if (!(amount > 0)) throw new BarbersError("invalidInput");

  const [before] = await db
    .select({ decision: barberShortfallDecisions.decision })
    .from(barberShortfallDecisions)
    .where(and(eq(barberShortfallDecisions.tenantId, tenantId), eq(barberShortfallDecisions.key, key)))
    .limit(1);
  const values = { decision, amount: String(amount), cashier, note: text, decidedBy: userId, decidedAt: new Date() };
  await db
    .insert(barberShortfallDecisions)
    .values({ tenantId, key, ...values })
    .onConflictDoUpdate({ target: [barberShortfallDecisions.tenantId, barberShortfallDecisions.key], set: values });
  return { amount, cashier, previous: (before?.decision as ShortfallDecision) ?? "pending" };
}
