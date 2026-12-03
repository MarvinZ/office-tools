import * as XLSX from "xlsx";
import { normalizeAmount, normalizeText } from "./normalize";

/**
 * Parser for the CIERRE GENERAL sheet of a daily closing, per the NOURA spec
 * §4.4 cell map, confirmed against the real November 2026 files:
 *
 *   I5 / K5    cashier of shift 1 / shift 2
 *   C8:D8      system total per shift
 *   C13:D13    net system total per shift; C19:D19 counted (methods + outflows)
 *   C25:D25    cash difference per shift ("DIFERENCIA") = net system − counted
 *   G17:L24    cash outflows ("salidas"): G who it was given to, J concept, L amount
 *   G30:L34    services on credit: G professional, I detail, J client, L amount
 *   G40:L45    products on credit: G product, H qty, I professional, K vendor, L amount
 *
 * Those are the usual positions, not limits (Brayan, Dec 2026: "importar cada
 * línea hasta encontrar el rótulo TOTAL; nunca limitarse a un número fijo de
 * filas"). Each G–L section is found by its header in column G ("SALIDAS…",
 * "SERVICIOS CREDITO…", "VENTA PRODUCTO A CREDITO") and read until its TOTAL
 * row, so rows the cashier inserted are imported. The per-shift cash rows are
 * found by their labels in column B the same way.
 *
 * Structural only, like parseFacturacion: names are kept as written and
 * matched to people by the import planner.
 */

export const CIERRE_GENERAL_SHEET = "CIERRE GENERAL";

export type ClosingOutflow = { sourceRow: number; who: string; concept: string; amount: number };
export type ClosingServiceOnCredit = { sourceRow: number; performer: string; detail: string; client: string; amount: number };
export type ClosingProductOnCredit = {
  sourceRow: number;
  product: string;
  quantity: number | null;
  person: string;
  vendor: string;
  amount: number;
};

/**
 * One cash shift ("corte"). difference > 0 means money is missing (a
 * shortfall charged to the shift's cashier, Brayan Nov 2026); < 0 a surplus.
 */
export type ClosingShift = { shift: 1 | 2; cashier: string; system: number; counted: number; difference: number };

export type CierreGeneral = {
  cashiers: { shift1: string; shift2: string };
  shifts: ClosingShift[];
  systemTotal: number | null;
  outflows: ClosingOutflow[];
  servicesOnCredit: ClosingServiceOnCredit[];
  productsOnCredit: ClosingProductOnCredit[];
};

export type CierreGeneralParseResult =
  | { ok: true; data: CierreGeneral }
  | { ok: false; error: "sheet_not_found"; sheetNames: string[] };

function text(ws: XLSX.WorkSheet, addr: string): string {
  const v = ws[addr]?.v;
  return v == null ? "" : String(v).trim();
}

function amount(ws: XLSX.WorkSheet, addr: string): number | null {
  return normalizeAmount(ws[addr]?.v);
}

/** How far a section may run before we stop looking for its TOTAL row. */
const MAX_SECTION_ROWS = 80;
const SEARCH_ROWS = 200;

const label = (ws: XLSX.WorkSheet, col: string, r: number) => normalizeText(text(ws, `${col}${r}`));

/**
 * First data row of a section: two rows below its header in column G (the
 * header, then the column titles). Falls back to the usual row when the
 * header can't be found.
 */
function sectionStart(ws: XLSX.WorkSheet, header: string, usual: number): number {
  for (let r = 1; r <= SEARCH_ROWS; r++) if (label(ws, "G", r).startsWith(header)) return r + 2;
  return usual;
}

/** Data rows from `first` until the section's TOTAL row in column G. */
function* sectionRows(ws: XLSX.WorkSheet, first: number) {
  for (let r = first; r < first + MAX_SECTION_ROWS; r++) {
    if (label(ws, "G", r).startsWith("TOTAL")) return;
    yield r;
  }
}

/** The n-th row (1-based) whose column-B label starts with `key`, or `usual`. */
function labelRow(ws: XLSX.WorkSheet, key: string, n: number, usual: number): number {
  let seen = 0;
  for (let r = 1; r <= SEARCH_ROWS; r++) {
    if (label(ws, "B", r).startsWith(key) && ++seen === n) return r;
  }
  return usual;
}

export function parseCierreGeneral(workbook: XLSX.WorkBook): CierreGeneralParseResult {
  const name = workbook.SheetNames.find((n) => normalizeText(n) === CIERRE_GENERAL_SHEET);
  if (!name) return { ok: false, error: "sheet_not_found", sheetNames: workbook.SheetNames };
  const ws = workbook.Sheets[name];

  const outflows: ClosingOutflow[] = [];
  for (const r of sectionRows(ws, sectionStart(ws, "SALIDAS", 17))) {
    const value = amount(ws, `L${r}`);
    if (!value) continue;
    outflows.push({ sourceRow: r, who: text(ws, `G${r}`), concept: text(ws, `J${r}`), amount: value });
  }

  const servicesOnCredit: ClosingServiceOnCredit[] = [];
  for (const r of sectionRows(ws, sectionStart(ws, "SERVICIOS CREDITO", 30))) {
    const value = amount(ws, `L${r}`);
    if (!value) continue;
    servicesOnCredit.push({
      sourceRow: r,
      performer: text(ws, `G${r}`),
      detail: text(ws, `I${r}`),
      client: text(ws, `J${r}`),
      amount: value,
    });
  }

  const productsOnCredit: ClosingProductOnCredit[] = [];
  for (const r of sectionRows(ws, sectionStart(ws, "VENTA PRODUCTO A CREDITO", 40))) {
    const value = amount(ws, `L${r}`);
    if (!value) continue;
    productsOnCredit.push({
      sourceRow: r,
      product: text(ws, `G${r}`),
      quantity: amount(ws, `H${r}`),
      person: text(ws, `I${r}`),
      vendor: text(ws, `K${r}`),
      amount: value,
    });
  }

  // Column B: SISTEMA, …, TOTAL (net system), …, TOTAL (counted), …, DIFERENCIA.
  const systemRow = labelRow(ws, "SISTEMA", 1, 8);
  const netRow = labelRow(ws, "TOTAL", 1, 13);
  const countedRow = labelRow(ws, "TOTAL", 2, 19);
  const diffRow = labelRow(ws, "DIFERENCIA", 1, 0);
  const shifts: ClosingShift[] = [];
  for (const [shift, col, cashierCell] of [[1, "C", "I5"], [2, "D", "K5"]] as const) {
    const system = amount(ws, `${col}${netRow}`) ?? 0;
    const counted = amount(ws, `${col}${countedRow}`) ?? 0;
    if (system === 0 && counted === 0) continue; // shift not used that day
    const written = diffRow ? amount(ws, `${col}${diffRow}`) : null;
    shifts.push({
      shift,
      cashier: text(ws, cashierCell),
      system,
      counted,
      difference: written ?? Math.round((system - counted) * 100) / 100,
    });
  }

  const shift1 = amount(ws, `C${systemRow}`);
  const shift2 = amount(ws, `D${systemRow}`);
  return {
    ok: true,
    data: {
      cashiers: { shift1: text(ws, "I5"), shift2: text(ws, "K5") },
      shifts,
      systemTotal: shift1 == null && shift2 == null ? null : (shift1 ?? 0) + (shift2 ?? 0),
      outflows,
      servicesOnCredit,
      productsOnCredit,
    },
  };
}
