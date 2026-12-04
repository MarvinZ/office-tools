import * as XLSX from "xlsx";
import { normalizeText } from "./closing-import/normalize";

/**
 * Shared pieces of the client and product/inventory imports (NOURA, Dec 2026):
 * read the first sheet of an .xlsx or .csv into a header row plus data rows,
 * suggest which column holds each field (by header name, Spanish or English),
 * and read cells as text, numbers or dates. Pure.
 */

export type Cell = string | number | boolean | Date | null;
export type SheetRows = { headers: string[]; rows: { row: number; cells: Cell[] }[] };

export type ImportField<K extends string = string> = { key: K; aliases: readonly string[]; required?: boolean };

/** Column index per field; null = not in the file. */
export type ColumnMapping<K extends string = string> = Partial<Record<K, number | null>>;

export function readWorkbook(bytes: ArrayBuffer | Uint8Array, fileName: string): XLSX.WorkBook {
  const csv = /\.csv$/i.test(fileName);
  // CSV: keep every cell as typed (no US-style date guessing), read as UTF-8.
  return csv
    ? XLSX.read(new TextDecoder("utf-8").decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), { type: "string", raw: true })
    : XLSX.read(bytes, { cellDates: true });
}

/** First sheet: the first non-empty row is the header; fully empty rows are skipped. */
export function sheetRows(wb: XLSX.WorkBook): SheetRows {
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return { headers: [], rows: [] };
  const aoa = XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, blankrows: true, defval: null, raw: true });
  const isEmpty = (r: Cell[]) => r.every((c) => c == null || String(c).trim() === "");
  const h = aoa.findIndex((r) => !isEmpty(r));
  if (h < 0) return { headers: [], rows: [] };
  const headers = aoa[h].map((c) => (c == null ? "" : String(c).trim()));
  const rows: SheetRows["rows"] = [];
  for (let i = h + 1; i < aoa.length; i++) {
    if (isEmpty(aoa[i])) continue;
    rows.push({ row: i + 1, cells: aoa[i] });
  }
  return { headers, rows };
}

/** Suggest a column per field: exact normalized match first, then "header contains alias". */
export function suggestMapping<K extends string>(headers: string[], fields: readonly ImportField<K>[]): ColumnMapping<K> {
  const norm = headers.map((h) => normalizeText(h));
  const used = new Set<number>();
  const out: ColumnMapping<K> = {};
  for (const pass of ["exact", "contains"] as const) {
    for (const f of fields) {
      if (out[f.key] != null) continue;
      const aliases = [f.key, ...f.aliases].map((a) => normalizeText(a));
      const i = norm.findIndex((h, idx) => !used.has(idx) && h !== "" && aliases.some((a) => (pass === "exact" ? h === a : h.includes(a))));
      if (i >= 0) {
        out[f.key] = i;
        used.add(i);
      }
    }
  }
  for (const f of fields) if (out[f.key] === undefined) out[f.key] = null;
  return out;
}

export function cellOf<K extends string>(cells: Cell[], mapping: ColumnMapping<K>, key: K): Cell {
  const i = mapping[key];
  return i == null ? null : (cells[i] ?? null);
}

export function textOf(v: Cell): string | null {
  if (v == null) return null;
  if (v instanceof Date) return isoDate(v);
  const s = String(v).trim();
  return s === "" ? null : s;
}

/** A number from a cell: "₡12 500,50", "12,500.50", "12500" … null = empty, NaN = not a number. */
export function numberOf(v: Cell): number | null {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (typeof v === "boolean" || v instanceof Date) return NaN;
  let s = v.replace(/[₡$\s]/g, "").trim();
  if (s === "") return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d+(,\d+)$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

function isoDate(d: Date): string {
  // Excel dates arrive as local-midnight Dates: read the calendar day in UTC
  // after adding the offset back, so no time zone can move it a day.
  const t = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return t.toISOString().slice(0, 10);
}

/** A date from a cell: Excel date, "dd/mm/yyyy", "dd-mm-yyyy" or "yyyy-mm-dd". null = empty, "invalid" = not a date. */
export function dateOf(v: Cell): string | null | "invalid" {
  if (v == null || (typeof v === "string" && v.trim() === "")) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "invalid" : isoDate(v);
  if (typeof v === "number") {
    const p = XLSX.SSF.parse_date_code(v);
    return p ? `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}` : "invalid";
  }
  const s = String(v).trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return "invalid";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "invalid";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "activo"/"active"/"sí"… → true, "inactivo"/"inactive"/"no" → false, empty → null, else "invalid". */
export function activeOf(v: Cell): boolean | null | "invalid" {
  const s = textOf(v);
  if (s == null) return null;
  const n = normalizeText(s).toLowerCase();
  if (["activo", "activa", "active", "si", "yes", "1", "true"].includes(n)) return true;
  if (["inactivo", "inactiva", "inactive", "no", "0", "false"].includes(n)) return false;
  return "invalid";
}

/** Phone for comparing: digits only, the Costa Rica code dropped (506 + 8 digits). */
export function phoneKey(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 0) return null;
  return d.length === 11 && d.startsWith("506") ? d.slice(3) : d;
}

export function emailKey(email: string | null | undefined): string | null {
  const e = (email ?? "").trim().toLowerCase();
  return e === "" ? null : e;
}

/** ID numbers compare without dashes, spaces or case. */
export function idKey(id: string | null | undefined): string | null {
  const k = (id ?? "").replace(/[\s-]/g, "").toUpperCase();
  return k === "" ? null : k;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A row's outcome as stored on the import (results screen + errors file). */
export type StoredRow = {
  row: number;
  action: string;
  name: string;
  issues: { code: string; field?: string; severity: string; values?: Record<string, string | number> }[];
  /** The row's values as read, for the errors file. */
  values: Record<string, unknown>;
};

/**
 * The errors file: every row that wasn't written because of an error or a
 * pending review, with its causes in words and the values it had.
 */
export function errorsWorkbook(
  rows: StoredRow[],
  labels: { sheet: string; row: string; name: string; result: string; causes: string; action: (a: string) => string; field: (k: string) => string; issue: (i: StoredRow["issues"][number]) => string }
): Buffer {
  const failed = rows.filter((r) => r.action === "error" || r.action === "review");
  const keys = [...new Set(failed.flatMap((r) => Object.keys(r.values)))];
  const text = (v: unknown) => (v == null ? "" : typeof v === "boolean" ? (v ? "✓" : "✗") : String(v));
  const aoa = [
    [labels.row, labels.name, labels.result, labels.causes, ...keys.map(labels.field)],
    ...failed.map((r) => [
      r.row,
      r.name,
      labels.action(r.action),
      r.issues.map((i) => (i.field ? `${labels.field(i.field)}: ` : "") + labels.issue(i)).join("\n"),
      ...keys.map((k) => text(r.values[k])),
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{ wch: 6 }, { wch: 28 }, { wch: 14 }, { wch: 50 }, ...keys.map(() => ({ wch: 16 }))];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, labels.sheet);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
