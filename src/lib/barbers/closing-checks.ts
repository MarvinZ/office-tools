import Decimal from "decimal.js";

/**
 * The checks a fortnight must pass before it can be closed (Brayan, Dec 2026:
 * "El sistema solamente podrá cerrar una liquidación cuando los resultados
 * coincidan con los cierres diarios y con los montos corregidos documentados",
 * and "cada regla del informe debe convertirse en una validación automática").
 *
 * Pure: services/barbers/closing-checks.ts gathers the facts. A failing check
 * blocks closing unless an admin records a visible, documented exception.
 * Nothing is ever adjusted automatically.
 */

export type ClosingCheckCode =
  | "invoiceEquation" // per person: invoice + outside-invoice = billable net + IVA paid
  | "totalsEquation" // the TOTAL row obeys the same equation and adds up its rows
  | "noNegativePayments" // no negative invoice or transfer
  | "everyDayClosed" // every operating day has a daily closing (imported or register)
  | "registersClosed" // no register shift of the period left open
  | "importsComplete" // each imported file still has all its lines and matched its sheet total
  | "noPendingMethod" // no service left with the "Pendiente" payment method
  | "fixedRatesApplied" // people with a fixed rate are paid at it on every imported line
  | "cardFeeRates"; // every line carries its payment method's current fee

export type CheckItem = Record<string, string | number>;
export type ClosingCheck = { code: ClosingCheckCode; ok: boolean; items: CheckItem[] };

export type SettlementRowFacts = {
  barberName: string;
  net: number;
  netBillable: number;
  ivaPaid: number;
  invoice: number;
  nonInvoiced: number;
  transfer: number;
  shortfall: number;
};

export type ClosingFacts = {
  /** Days of the fortnight up to today (days still to come aren't required). */
  days: string[];
  closedWeekdays: number[];
  rows: SettlementRowFacts[];
  totals: Omit<SettlementRowFacts, "barberName">;
  /** Per day: is there an imported closing, and how many register shifts closed / open. */
  coverage: { date: string; importedFile: boolean; closedShifts: number; openShifts: number }[];
  /** Imported files: lines now in the system vs. lines imported, and the import's warning codes. */
  files: { date: string; fileName: string; linesNow: number; linesImported: number; warnings: string[] }[];
  pendingMethodLines: { date: string; barberName: string; amount: number }[];
  rateMismatches: { barberName: string; fixed: number; count: number }[];
  feeMismatches: { methodName: string; lineFee: number; methodFee: number; count: number }[];
};

const CENT = new Decimal("0.005");
const off = (a: Decimal.Value, b: Decimal.Value) => new Decimal(a).minus(b).abs().gt(CENT);

function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Import warnings that mean the file's lines don't add up to the sheet. */
const BLOCKING_IMPORT_WARNINGS = new Set(["total_mismatch", "missing_amount", "pending_method", "missing_rate"]);

export function runClosingChecks(f: ClosingFacts): ClosingCheck[] {
  const check = (code: ClosingCheckCode, items: CheckItem[]): ClosingCheck => ({ code, ok: items.length === 0, items });
  const eq = (r: Omit<SettlementRowFacts, "barberName">) =>
    new Decimal(r.invoice).plus(r.nonInvoiced).minus(r.netBillable).minus(r.ivaPaid);

  const invoiceRows: CheckItem[] = [];
  for (const r of f.rows) {
    const billable = Decimal.max(0, r.net);
    if (off(r.netBillable, billable) || off(eq(r), 0)) {
      invoiceRows.push({ name: r.barberName, difference: eq(r).toDecimalPlaces(2).toNumber() });
    }
  }

  const totalsItems: CheckItem[] = [];
  const sum = (k: keyof Omit<SettlementRowFacts, "barberName">) => f.rows.reduce((acc, r) => acc.plus(r[k]), new Decimal(0));
  if (off(eq(f.totals), 0)) totalsItems.push({ what: "equation", difference: eq(f.totals).toDecimalPlaces(2).toNumber() });
  for (const k of ["netBillable", "ivaPaid", "invoice", "nonInvoiced", "transfer", "shortfall"] as const) {
    if (off(f.totals[k], sum(k))) totalsItems.push({ what: k, total: f.totals[k], rows: sum(k).toNumber() });
  }
  // The pending balance is the negative nets, turned positive.
  const negatives = f.rows.reduce((acc, r) => acc.plus(Decimal.max(0, new Decimal(r.net).neg())), new Decimal(0));
  if (off(f.totals.shortfall, negatives)) totalsItems.push({ what: "pendingBalance", total: f.totals.shortfall, rows: negatives.toNumber() });

  const negative = f.rows
    .filter((r) => r.invoice < 0 || r.transfer < 0)
    .map((r) => ({ name: r.barberName, invoice: r.invoice, transfer: r.transfer }));

  const coverage = new Map(f.coverage.map((c) => [c.date, c]));
  const missingDays = f.days
    .filter((d) => !f.closedWeekdays.includes(weekday(d)))
    .filter((d) => {
      const c = coverage.get(d);
      return !c || (!c.importedFile && c.closedShifts === 0);
    })
    .map((date) => ({ date }));
  const openRegisters = f.coverage.filter((c) => c.openShifts > 0).map((c) => ({ date: c.date, count: c.openShifts }));

  const incompleteFiles: CheckItem[] = [];
  for (const file of f.files) {
    const problems = file.warnings.filter((w) => BLOCKING_IMPORT_WARNINGS.has(w));
    if (file.linesNow !== file.linesImported || problems.length > 0) {
      incompleteFiles.push({ date: file.date, file: file.fileName, linesNow: file.linesNow, linesImported: file.linesImported, problems: [...new Set(problems)].join(", ") });
    }
  }

  return [
    check("invoiceEquation", invoiceRows),
    check("totalsEquation", totalsItems),
    check("noNegativePayments", negative),
    check("everyDayClosed", missingDays),
    check("registersClosed", openRegisters),
    check("importsComplete", incompleteFiles),
    check("noPendingMethod", f.pendingMethodLines),
    check("fixedRatesApplied", f.rateMismatches),
    check("cardFeeRates", f.feeMismatches),
  ];
}

export function checksPass(checks: ClosingCheck[]): boolean {
  return checks.every((c) => c.ok);
}
