import { describe, expect, it } from "vitest";
import { checksPass, runClosingChecks, type ClosingFacts, type SettlementRowFacts } from "./closing-checks";
import { computeBarberSettlement } from "./settlement";

const row = (name: string, r: Partial<SettlementRowFacts>): SettlementRowFacts => ({
  barberName: name, net: 0, netBillable: 0, ivaPaid: 0, invoice: 0, nonInvoiced: 0, transfer: 0, shortfall: 0, ...r,
});
const totalsOf = (rows: SettlementRowFacts[]) => {
  const k = ["net", "netBillable", "ivaPaid", "invoice", "nonInvoiced", "transfer", "shortfall"] as const;
  return Object.fromEntries(k.map((key) => [key, rows.reduce((n, r) => n + r[key], 0)])) as ClosingFacts["totals"];
};

function facts(over: Partial<ClosingFacts> = {}): ClosingFacts {
  const rows = over.rows ?? [row("Ana", { net: 1000, netBillable: 1000, ivaPaid: 130, invoice: 1130, transfer: 1130 })];
  return {
    days: ["2026-11-16", "2026-11-17"],
    closedWeekdays: [],
    rows,
    totals: totalsOf(rows),
    coverage: [
      { date: "2026-11-16", importedFile: true, closedShifts: 0, openShifts: 0 },
      { date: "2026-11-17", importedFile: false, closedShifts: 2, openShifts: 0 },
    ],
    files: [{ date: "2026-11-16", fileName: "CIERRE 16-11-2026.xlsx", linesNow: 37, linesImported: 37, warnings: [] }],
    pendingMethodLines: [],
    rateMismatches: [],
    feeMismatches: [],
    ...over,
  };
}
const failing = (f: ClosingFacts) => runClosingChecks(f).filter((c) => !c.ok).map((c) => c.code);

describe("closing checks (Brayan, Dec 2026)", () => {
  it("a consistent fortnight passes every check", () => {
    expect(checksPass(runClosingChecks(facts()))).toBe(true);
  });

  it("the correction document's case: a negative net is a pending balance, not a smaller total invoice", () => {
    // Genesis Salas, 16–30 Nov 2026: no services, ₡104,000 products + ₡1,900 vale.
    const s = computeBarberSettlement(
      { profile: { appliesMaintenance: true, ivaBaseRate: 1, ivaInformative: false, fortnightlyAddition: 0 }, lines: [], vales: [1900], productCredit: [104000], tips: [] },
      { ivaRate: 0.13, maintenanceDailyFee: 1000 }
    );
    expect(s).toMatchObject({ net: -105900, netBillable: 0, iva: 0, invoice: 0, transfer: 0, shortfall: 105900 });
    const rows = [row("Otro", { net: 1000, netBillable: 1000, ivaPaid: 130, invoice: 1130, transfer: 1130 }), row("Genesis S", s)];
    const f = facts({ rows });
    expect(checksPass(runClosingChecks(f))).toBe(true);
    // The TOTAL row compares billable net, not calculated net, with IVA and invoice.
    expect(f.totals.invoice).toBe(f.totals.netBillable + f.totals.ivaPaid);
    expect(f.totals.shortfall).toBe(105900);
  });

  it("a row whose invoice isn't billable net + IVA fails", () => {
    const rows = [row("Ana", { net: 1000, netBillable: 1000, ivaPaid: 130, invoice: 1000, transfer: 1000 })];
    expect(failing(facts({ rows }))).toEqual(["invoiceEquation", "totalsEquation"]);
  });

  it("a TOTAL row that doesn't add up its rows fails", () => {
    const f = facts();
    expect(failing({ ...f, totals: { ...f.totals, invoice: f.totals.invoice + 100, transfer: f.totals.transfer } })).toContain("totalsEquation");
  });

  it("an operating day with no closing fails (the 21/11 file that landed in October)", () => {
    const f = facts({ coverage: [facts().coverage[0]] });
    const c = runClosingChecks(f).find((x) => x.code === "everyDayClosed")!;
    expect(c).toMatchObject({ ok: false, items: [{ date: "2026-11-17" }] });
    // A day the shop doesn't open isn't required (17 Nov 2026 is a Tuesday).
    expect(failing({ ...f, closedWeekdays: [2] })).toEqual([]);
  });

  it("an open register shift fails", () => {
    const f = facts();
    f.coverage[1].openShifts = 1;
    expect(failing(f)).toEqual(["registersClosed"]);
  });

  it("an imported file that lost lines or didn't match its sheet fails", () => {
    expect(failing(facts({ files: [{ date: "2026-11-16", fileName: "x", linesNow: 36, linesImported: 37, warnings: [] }] }))).toEqual(["importsComplete"]);
    expect(failing(facts({ files: [{ date: "2026-11-16", fileName: "x", linesNow: 37, linesImported: 37, warnings: ["total_mismatch", "rate_differs"] }] }))).toEqual([
      "importsComplete",
    ]);
    // Warnings that don't affect the totals don't block.
    expect(failing(facts({ files: [{ date: "2026-11-16", fileName: "x", linesNow: 37, linesImported: 37, warnings: ["rate_differs"] }] }))).toEqual([]);
  });

  it("pending methods, rates other than a fixed one, and stale card fees each fail", () => {
    expect(failing(facts({ pendingMethodLines: [{ date: "2026-11-16", barberName: "Ana", amount: 4000 }] }))).toEqual(["noPendingMethod"]);
    expect(failing(facts({ rateMismatches: [{ barberName: "Genesis G", fixed: 0.5, count: 1 }] }))).toEqual(["fixedRatesApplied"]);
    // The 16–30 Nov card lines kept 6 % after the method moved to 6.5 %.
    expect(failing(facts({ feeMismatches: [{ methodName: "Tarjeta", lineFee: 0.06, methodFee: 0.065, count: 165 }] }))).toEqual(["cardFeeRates"]);
  });

  it("a negative invoice or transfer fails", () => {
    const rows = [row("Ana", { net: -5, netBillable: 0, invoice: -5, transfer: -5, shortfall: 5, nonInvoiced: 5 })];
    expect(failing(facts({ rows }))).toContain("noNegativePayments");
  });
});
