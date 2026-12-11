import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { barberBulkImports } from "@/db/schema";
import { readWorkbook, sheetRows, suggestMapping, type Cell, type ColumnMapping, type ImportField, type SheetRows } from "@/lib/barbers/bulk-import";
export { errorsWorkbook, type StoredRow } from "@/lib/barbers/bulk-import";
import { userNames } from "./audit";
import { BarbersError } from "@/lib/barbers/errors";

/** Shared by the client and product/inventory imports: read, describe and list them. */

export function readSheet(bytes: ArrayBuffer, fileName: string): SheetRows {
  return sheetRows(readWorkbook(bytes, fileName));
}

export function fileHash(bytes: ArrayBuffer): string {
  return createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
}

/**
 * The same file can't be imported twice (master spec §10.1): a second "add"
 * would double the stock. Allowed again once the earlier import was reverted.
 */
export async function assertFileNotImported(tenantId: string, kind: "clients" | "products", bytes: ArrayBuffer) {
  const [prev] = await db
    .select({ createdAt: barberBulkImports.createdAt, fileName: barberBulkImports.fileName })
    .from(barberBulkImports)
    .where(and(eq(barberBulkImports.tenantId, tenantId), eq(barberBulkImports.kind, kind), eq(barberBulkImports.fileHash, fileHash(bytes)), eq(barberBulkImports.status, "imported")))
    .limit(1);
  if (prev) {
    throw new BarbersError("fileAlreadyImported", { file: prev.fileName, date: prev.createdAt.toISOString().slice(0, 10) });
  }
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
