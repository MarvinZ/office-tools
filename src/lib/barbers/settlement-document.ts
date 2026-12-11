import * as XLSX from "xlsx";
import type { BarberSettlement } from "./settlement";

/**
 * The individual settlement ("liquidación individual", spec §10.1) as an
 * ordered list of lines. Shared by the printable page and the Excel export so
 * both always show the same concepts in the same order. Labels are i18n keys
 * under barbers.settlementDoc; callers translate.
 */

export type SettlementDocLineKey =
  | "serviceIncome"
  | "addition"
  | "cardFee"
  | "maintenance"
  | "productCredit"
  | "servicesReceived"
  | "vales"
  | "carryOver"
  | "warrantyClawback"
  | "net"
  | "netBillable"
  | "shortfall"
  | "iva"
  | "invoice"
  | "nonInvoiced"
  | "taxableIncome"
  | "netTaxable"
  | "complement"
  | "tips"
  | "transfer";

export type SettlementDocLine = {
  key: SettlementDocLineKey;
  amount: number;
  /** "+" adds, "−" deducts, "=" is a subtotal/result. */
  sign: "+" | "−" | "=";
  strong?: boolean;
  /** Shown highlighted (Maicol's complement, so it isn't mistaken for an extra commission). */
  highlight?: boolean;
};

/**
 * `audience`: "internal" (default) shows everything. "receipt" is what the
 * professional receives: for someone paid without IVA the IVA line is left out
 * entirely, so they only see what they're paid (Brayan, Nov 2026); the
 * calculated IVA stays in the internal views.
 */
export function settlementDocLines(
  s: BarberSettlement,
  audience: "internal" | "receipt" = "internal"
): SettlementDocLine[] {
  // 50 % with IVA + 50 % complement (Maicol, "Regla especial", Dec 2026): the
  // deductions come off the taxable half once; the complement is added after
  // the invoice, without IVA. Only while the taxable net isn't negative.
  if (s.taxableIncome != null && s.net >= 0 && s.ivaBase >= 0) return splitLines(s, audience);
  const lines: SettlementDocLine[] = [{ key: "serviceIncome", amount: s.serviceIncome, sign: "+" }];
  if (s.addition !== 0) lines.push({ key: "addition", amount: s.addition, sign: "+" });
  pushDeductions(lines, s);
  lines.push(
    { key: "net", amount: s.net, sign: "=" },
    // A negative net isn't billed: billable net 0 and the rest as a pending balance.
    ...(s.net < 0
      ? [
          { key: "netBillable" as const, amount: s.netBillable, sign: "=" as const },
          { key: "shortfall" as const, amount: s.shortfall, sign: "=" as const },
        ]
      : []),
    // Informative IVA is shown but not added — internal views only.
    ...(audience === "receipt" && s.ivaInformative
      ? []
      : [{ key: "iva" as const, amount: s.iva, sign: (s.ivaInformative ? "=" : "+") as "=" | "+" }]),
    { key: "invoice", amount: s.invoice, sign: "=" },
    ...(s.nonInvoiced !== 0 ? [{ key: "nonInvoiced" as const, amount: s.nonInvoiced, sign: "+" as const }] : []),
    { key: "tips", amount: s.tips, sign: "+" },
    { key: "transfer", amount: s.transfer, sign: "=", strong: true }
  );
  return lines;
}

function pushDeductions(lines: SettlementDocLine[], s: BarberSettlement) {
  lines.push(
    { key: "cardFee", amount: s.cardFee, sign: "−" },
    { key: "maintenance", amount: s.maintenance, sign: "−" },
    { key: "productCredit", amount: s.productCredit, sign: "−" },
    ...(s.servicesReceived !== 0
      ? [{ key: "servicesReceived" as const, amount: s.servicesReceived, sign: "−" as const }]
      : []),
    { key: "vales", amount: s.vales, sign: "−" },
    ...(s.carryOver !== 0 ? [{ key: "carryOver" as const, amount: s.carryOver, sign: "−" as const }] : []),
    ...(s.warrantyClawback !== 0
      ? [{ key: "warrantyClawback" as const, amount: s.warrantyClawback, sign: "−" as const }]
      : []),
  );
}

function splitLines(s: BarberSettlement, audience: "internal" | "receipt"): SettlementDocLine[] {
  const lines: SettlementDocLine[] = [{ key: "taxableIncome", amount: s.taxableIncome ?? 0, sign: "+" }];
  pushDeductions(lines, s);
  lines.push({ key: "netTaxable", amount: s.ivaBase, sign: "=" });
  if (!(audience === "receipt" && s.ivaInformative)) {
    lines.push({ key: "iva", amount: s.iva, sign: s.ivaInformative ? "=" : "+" });
  }
  lines.push(
    { key: "invoice", amount: s.invoice, sign: "=" },
    { key: "complement", amount: s.nonInvoiced, sign: "+", highlight: true },
    { key: "tips", amount: s.tips, sign: "+" },
    { key: "transfer", amount: s.transfer, sign: "=", strong: true }
  );
  return lines;
}

// ── Excel workbook ───────────────────────────────────────────────────────────

export type WorkbookBarber = BarberSettlement & {
  barberId: string;
  barberName: string;
  idNumber: string | null;
  iban: string | null;
};

export type WorkbookLabels = {
  summarySheet: string;
  transfersSheet: string;
  title: string; // "Settlements · 1st fortnight · 01/10/2026 – 15/10/2026"
  status: string; // "Closed 16/10/2026" or "Preliminary — not closed"
  summaryHeaders: string[]; // barber, services, days, then one per SUMMARY_KEYS
  total: string;
  transferHeaders: [string, string, string, string]; // barber, id number, IBAN, amount
  servicesLabel: string;
  daysLabel: string;
  idNumberLabel: string;
  ibanLabel: string;
  line: (key: SettlementDocLineKey) => string;
  /** Shortfall note; toSalary = it's a salary deduction, not a balance owed. */
  shortfall: (amount: number, toSalary: boolean) => string;
  mixedSheet: string;
  mixedHeaders: [string, string, string, string, string]; // barber, rate, services, charged, income
};

const SUMMARY_KEYS = [
  "serviceIncome", "addition", "cardFee", "maintenance", "productCredit", "servicesReceived", "vales", "carryOver",
  "warrantyClawback", "net", "netBillable", "iva", "invoice", "nonInvoiced", "tips", "transfer", "shortfall",
] as const;

const MONEY = "#,##0.00";

function formatMoneyCells(ws: XLSX.WorkSheet, firstRow: number, lastRow: number, cols: number[]) {
  for (let r = firstRow; r <= lastRow; r++) {
    for (const c of cols) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === "number") cell.z = MONEY;
    }
  }
}

/** Excel sheet names: ≤31 chars, no []:*?/\, unique within the workbook. */
function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * One workbook per fortnight: a summary sheet (all barbers + totals), a bank
 * transfer sheet (who gets paid how much, where) and one sheet per barber with
 * their individual settlement.
 */
export function buildSettlementWorkbook(
  rows: WorkbookBarber[],
  totals: Record<(typeof SUMMARY_KEYS)[number] | "serviceCount", number>,
  labels: WorkbookLabels
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();

  // Summary
  const header = [labels.title, "", labels.status];
  const summary: (string | number)[][] = [
    header,
    [],
    labels.summaryHeaders,
    ...rows.map((r) => [r.barberName, r.serviceCount, r.daysWorked, ...SUMMARY_KEYS.map((k) => r[k])]),
    [labels.total, totals.serviceCount, "", ...SUMMARY_KEYS.map((k) => totals[k])],
  ];
  const summaryWs = XLSX.utils.aoa_to_sheet(summary);
  formatMoneyCells(summaryWs, 3, summary.length - 1, SUMMARY_KEYS.map((_, i) => i + 3));
  summaryWs["!cols"] = [{ wch: 24 }, { wch: 9 }, { wch: 7 }, ...SUMMARY_KEYS.map(() => ({ wch: 13 }))];
  XLSX.utils.book_append_sheet(wb, summaryWs, sheetName(labels.summarySheet, used));

  // Bank transfers — only barbers actually owed money.
  const payees = rows.filter((r) => r.transfer > 0);
  const transfers: (string | number)[][] = [
    [labels.title, "", labels.status],
    [],
    labels.transferHeaders,
    ...payees.map((r) => [r.barberName, r.idNumber ?? "", r.iban ?? "", r.transfer]),
    [labels.total, "", "", payees.reduce((n, r) => n + r.transfer, 0)],
  ];
  const transfersWs = XLSX.utils.aoa_to_sheet(transfers);
  formatMoneyCells(transfersWs, 3, transfers.length - 1, [3]);
  transfersWs["!cols"] = [{ wch: 24 }, { wch: 14 }, { wch: 28 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, transfersWs, sheetName(labels.transfersSheet, used));

  // "Mixtos" (spec §10.3): services by commission rate, for barbers paid at
  // more than one rate.
  const mixed = rows.filter((r) => r.byRate.length > 1);
  if (mixed.length > 0) {
    const aoa: (string | number)[][] = [
      [labels.title, "", labels.status],
      [],
      labels.mixedHeaders,
      ...mixed.flatMap((r) =>
        r.byRate.map((b, i) => [i === 0 ? r.barberName : "", `${Math.round(b.rate * 10000) / 100}%`, b.count, b.grossCharged, b.income])
      ),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    formatMoneyCells(ws, 3, aoa.length - 1, [3, 4]);
    ws["!cols"] = [{ wch: 24 }, { wch: 8 }, { wch: 9 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName(labels.mixedSheet, used));
  }

  // One sheet per barber
  for (const r of rows) {
    const aoa: (string | number)[][] = [
      [r.barberName],
      [labels.title],
      [labels.status],
      [],
      [labels.idNumberLabel, r.idNumber ?? ""],
      [labels.ibanLabel, r.iban ?? ""],
      [labels.servicesLabel, r.serviceCount],
      [labels.daysLabel, r.daysWorked],
      [],
      ...settlementDocLines(r).map((l) => [`${l.sign} ${labels.line(l.key)}`, l.amount]),
    ];
    if (r.shortfall > 0) aoa.push([], [labels.shortfall(r.shortfall, r.shortfallToSalary)]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    formatMoneyCells(ws, 9, aoa.length - 1, [1]);
    ws["!cols"] = [{ wch: 36 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName(r.barberName, used));
  }

  return wb;
}

// ── Individual receipt (NOURA reconciliation §10, Dec 2026) ─────────────────

export type ReceiptItemLike = { date: string; description: string; amount: number };

export type ReceiptLike = BarberSettlement & {
  barberName: string;
  idNumber: string | null;
  iban: string | null;
  bankName: string | null;
  specialty: string | null;
  number: string | null;
  cardRate: number | null;
  servicesReceivedItems: ReceiptItemLike[];
  productCreditItems: ReceiptItemLike[];
  valeItems: ReceiptItemLike[];
};

export type ReceiptLabels = {
  business: string;
  heading: string;
  period: string; // already formatted
  status: string; // already translated
  draft: string; // shown instead of a number while preliminary
  field: (key: "number" | "status" | "period" | "name" | "idNumber" | "specialty" | "bank" | "iban" | "ivaTreatment" | "services" | "days") => string;
  ivaTreatment: string; // already translated for this person
  line: (key: SettlementDocLineKey) => string;
  card: { title: string; base: string; rate: string; amount: string };
  sections: { servicesReceived: string; productCredit: string; vales: string; total: string };
  fmtDay: (date: string) => string;
  footer: string[];
};

/**
 * One professional's receipt as a single sheet: header, person, production,
 * the settlement lines, the card fee as base × rate, and each deduction's
 * origin line by line (services on credit are never folded into "others").
 */
export function buildReceiptWorkbook(r: ReceiptLike, labels: ReceiptLabels): XLSX.WorkBook {
  const aoa: (string | number)[][] = [
    [labels.business],
    [labels.heading],
    [labels.field("number"), r.number ?? labels.draft],
    [labels.field("status"), labels.status],
    [labels.field("period"), labels.period],
    [],
    [labels.field("name"), r.barberName],
    [labels.field("idNumber"), r.idNumber ?? ""],
    [labels.field("specialty"), r.specialty ?? ""],
    [labels.field("bank"), r.bankName ?? ""],
    [labels.field("iban"), r.iban ?? ""],
    [labels.field("ivaTreatment"), labels.ivaTreatment],
    [labels.field("services"), r.serviceCount],
    [labels.field("days"), r.daysWorked],
    [],
    ...settlementDocLines(r, "receipt").map((l) => [`${l.sign} ${labels.line(l.key)}`, l.amount]),
    [],
    [labels.card.title],
    [labels.card.base, r.cardBase],
    [labels.card.rate, r.cardRate != null ? `${Math.round(r.cardRate * 100000) / 1000}%` : "—"],
    [labels.card.amount, r.cardFee],
  ];
  const section = (title: string, items: ReceiptItemLike[]) => {
    if (items.length === 0) return;
    aoa.push([], [title]);
    for (const i of items) aoa.push([labels.fmtDay(i.date), i.description, i.amount]);
    aoa.push([labels.sections.total, "", items.reduce((n, i) => n + i.amount, 0)]);
  };
  section(labels.sections.servicesReceived, r.servicesReceivedItems);
  section(labels.sections.productCredit, r.productCreditItems);
  section(labels.sections.vales, r.valeItems);
  if (labels.footer.length) aoa.push([], ...labels.footer.map((f) => [f]));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // Money from the first settlement line on (the counts above stay plain numbers).
  formatMoneyCells(ws, 15, aoa.length - 1, [1, 2]);
  ws["!cols"] = [{ wch: 34 }, { wch: 34 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName(r.barberName, new Set()));
  return wb;
}
