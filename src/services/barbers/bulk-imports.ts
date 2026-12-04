import { createHash } from "node:crypto";
import * as XLSX from "xlsx";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { barberBulkImports } from "@/db/schema";
import { readWorkbook, sheetRows, suggestMapping, type Cell, type ColumnMapping, type ImportField, type SheetRows } from "@/lib/barbers/bulk-import";
import { userNames } from "./audit";
import { BarbersError } from "@/lib/barbers/errors";

/** Shared by the client and product/inventory imports: read, describe and list them. */

export function readSheet(bytes: ArrayBuffer, fileName: string): SheetRows {
  return sheetRows(readWorkbook(bytes, fileName));
}

export function fileHash(bytes: ArrayBuffer): string {
  return createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
}

export type FileOverview = {
  headers: string[];
  rowCount: number;
  sample: string[][]; // first rows as text, for the mapping step
  mapping: ColumnMapping;
};

/** What's in the file and which column looks like each field (step "relate columns"). */
export function describeFile<K extends string>(bytes: ArrayBuffer, fileName: string, fields: readonly ImportField<K>[]): FileOverview {
  const sheet = readSheet(bytes, fileName);
  const text = (c: Cell) => (c == null ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c));
  return {
    headers: sheet.headers,
    rowCount: sheet.rows.length,
    sample: sheet.rows.slice(0, 3).map((r) => sheet.headers.map((_, i) => text(r.cells[i] ?? null))),
    mapping: suggestMapping(sheet.headers, fields),
  };
}

export type ImportListItem = {
  id: string;
  fileName: string;
  mode: string | null;
  locationId: string | null;
  status: string;
  counts: Record<string, number>;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  revertedAt: Date | null;
  revertReason: string | null;
};

export async function listImports(tenantId: string, kind: "clients" | "products"): Promise<ImportListItem[]> {
  const rows = await db
    .select()
    .from(barberBulkImports)
    .where(and(eq(barberBulkImports.tenantId, tenantId), eq(barberBulkImports.kind, kind)))
    .orderBy(desc(barberBulkImports.createdAt))
    .limit(50);
  const names = await userNames([...new Set(rows.map((r) => r.createdBy))]);
  return rows.map((r) => ({
    id: r.id,
    fileName: r.fileName,
    mode: r.mode,
    locationId: r.locationId,
    status: r.status,
    counts: r.counts as Record<string, number>,
    createdBy: r.createdBy,
    createdByName: names.get(r.createdBy) ?? r.createdBy,
    createdAt: r.createdAt,
    revertedAt: r.revertedAt,
    revertReason: r.revertReason,
  }));
}

export async function getImport(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(barberBulkImports)
    .where(and(eq(barberBulkImports.tenantId, tenantId), eq(barberBulkImports.id, id)))
    .limit(1);
  return row ?? null;
}

/** A row's outcome as stored on the import (results screen + errors file). */
export type StoredRow = {
  row: number;
  action: string;
  name: string;
  issues: { code: string; field?: string; severity: string; values?: Record<string, string | number> }[];
  /** The row's values as read, for the errors file. */
  values: Record<string, unknown>;
};

const MAX_BYTES = 5 * 1024 * 1024;

/** The uploaded file (.xlsx or .csv) and the JSON options from an import form. */
export async function readImportForm<O>(fd: FormData): Promise<{ bytes: ArrayBuffer; fileName: string; options: O }> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new BarbersError("chooseFiles");
  if (!/\.(xlsx|csv)$/i.test(file.name)) throw new BarbersError("onlyXlsxOrCsv", { name: file.name });
  if (file.size > MAX_BYTES) throw new BarbersError("fileTooLarge", { name: file.name });
  let options = {} as O;
  try {
    options = JSON.parse(String(fd.get("options") ?? "{}")) as O;
  } catch {
    throw new BarbersError("invalidInput");
  }
  return { bytes: await file.arrayBuffer(), fileName: file.name, options };
}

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
