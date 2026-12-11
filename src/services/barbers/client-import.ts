import { and, eq, inArray } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "@/db";
import { barberActivities, barberAppointments, barberBulkImports, barberClients, productCustomerSales } from "@/db/schema";
import { CLIENT_FIELDS, planClientImport, type ClientField, type ClientPlan, type DuplicateAction, type ExistingClient } from "@/lib/barbers/client-import";
import type { ColumnMapping } from "@/lib/barbers/bulk-import";
import { todayBusinessDate } from "@/lib/barbers/dates";
import { BarbersError } from "@/lib/barbers/errors";
import { listLocations } from "./locations";
import { assertFileNotImported, fileHash, getImport, readSheet, type StoredRow } from "./bulk-imports";
import { showValue, type ImportPreview } from "@/lib/barbers/import-display";

/**
 * Client bulk import (NOURA, Dec 2026): template, preview and apply in one
 * batch, history and revert. Planning is pure (lib/barbers/client-import.ts);
 * this file loads the data it needs and writes the result. Admins only (the
 * actions check it).
 */

export type ClientImportOptions = {
  mapping: ColumnMapping<ClientField>;
  decisions: Record<number, DuplicateAction>;
  defaultAction: DuplicateAction;
  locationId: string | null; // the import's location (recorded; doesn't change rows)
};

export function clientTemplate(headers: Record<ClientField, string>, sheetName: string): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([CLIENT_FIELDS.map((f) => headers[f.key])]);
  ws["!cols"] = CLIENT_FIELDS.map(() => ({ wch: 22 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

async function loadExisting(tenantId: string): Promise<ExistingClient[]> {
  const rows = await db.select().from(barberClients).where(eq(barberClients.tenantId, tenantId));
  return rows.map((c) => ({
    id: c.id,
    fullName: c.fullName,
    phone: c.phone,
    email: c.email,
    idType: c.idType,
    idNumber: c.idNumber,
    birthDate: c.birthDate,
    origin: c.origin,
    locationId: c.locationId,
    notes: c.notes,
    status: c.status === "inactive" ? "inactive" : "active",
  }));
}

export async function previewClientImport(tenantId: string, bytes: ArrayBuffer, fileName: string, o: ClientImportOptions): Promise<ClientPlan> {
  await assertFileNotImported(tenantId, "clients", bytes);
  const [existing, locations] = await Promise.all([loadExisting(tenantId), listLocations(tenantId)]);
  return planClientImport({
    sheet: readSheet(bytes, fileName),
    mapping: o.mapping,
    existing,
    locations: locations.map((l) => ({ id: l.id, name: l.name })),
    decisions: o.decisions,
    defaultAction: o.defaultAction,
    today: todayBusinessDate(),
  });
}

/** The plan as the preview table shows it (location ids → names). */
export async function previewClientImportView(tenantId: string, bytes: ArrayBuffer, fileName: string, o: ClientImportOptions): Promise<ImportPreview> {
  const [plan, locations] = await Promise.all([previewClientImport(tenantId, bytes, fileName, o), listLocations(tenantId)]);
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const show = (k: string, v: unknown) => showValue(k === "locationId" && typeof v === "string" ? (locName.get(v) ?? v) : v);
  return {
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      row: r.row,
      action: r.action,
      name: r.values.fullName,
      match: r.duplicate ? { name: r.duplicate.name, by: r.duplicate.by } : null,
      decidable: !!r.duplicate && r.action !== "error" && !r.issues.some((i) => i.code === "ambiguousDuplicate"),
      issues: r.issues,
      changes: Object.entries(r.changes).map(([field, pair]) => ({ field: field === "locationId" ? "location" : field, from: show(field, pair![0]), to: show(field, pair![1]) })),
      stock: null,
    })),
  };
}

type ClientUndo = {
  created: string[];
  updated: { id: string; previous: Record<string, unknown> }[];
  stamp: string; // updated_at written on every created/updated client
};

/** Write the plan in ONE batch and record the import. Rows with errors or under review are not written. */
export async function applyClientImport(
  tenantId: string,
  userId: string,
  bytes: ArrayBuffer,
  fileName: string,
  o: ClientImportOptions
): Promise<{ id: string; counts: ClientPlan["counts"] }> {
  const plan = await previewClientImport(tenantId, bytes, fileName, o);
  const writes = plan.rows.filter((r) => r.action === "create" || r.action === "update" || r.action === "merge");
  if (writes.length === 0) throw new BarbersError("noRowsToImport");
  const importId = crypto.randomUUID();
  const stamp = new Date();
  const undo: ClientUndo = { created: [], updated: [], stamp: stamp.toISOString() };

  const creates = plan.rows
    .filter((r) => r.action === "create")
    .map((r) => {
      const id = crypto.randomUUID();
      undo.created.push(id);
      return { id, tenantId, ...r.values, status: r.values.status ?? "active", importId, createdBy: userId, createdAt: stamp, updatedAt: stamp };
    });
  const updates = plan.rows
    .filter((r) => (r.action === "update" || r.action === "merge") && r.duplicate)
    .map((r) => {
      const set = Object.fromEntries(Object.entries(r.changes).map(([k, [, next]]) => [k, next]));
      undo.updated.push({ id: r.duplicate!.id, previous: Object.fromEntries(Object.entries(r.changes).map(([k, [prev]]) => [k, prev])) });
      return db
        .update(barberClients)
        .set({ ...set, updatedAt: stamp })
        .where(and(eq(barberClients.tenantId, tenantId), eq(barberClients.id, r.duplicate!.id)));
    });

  const stored: StoredRow[] = plan.rows.map((r) => ({
    row: r.row,
    action: r.action,
    name: r.values.fullName,
    issues: r.issues,
    values: { ...r.values, duplicateOf: r.duplicate?.name ?? null },
  }));

  await db.batch([
    db.insert(barberBulkImports).values({
      id: importId,
      tenantId,
      kind: "clients",
      fileName,
      fileHash: fileHash(bytes),
      locationId: o.locationId,
      mode: null,
      counts: plan.counts,
      rows: stored,
      undo,
      createdBy: userId,
      createdAt: stamp,
    }),
    ...(creates.length ? [db.insert(barberClients).values(creates)] : []),
    ...updates,
  ] as unknown as Parameters<typeof db.batch>[0]);
  return { id: importId, counts: plan.counts };
}

/**
 * Revert: delete the clients it created and restore the fields it changed —
 * only while nothing later depends on them (no sale, service or appointment
 * for a created client, no edit since on any of them).
 */
export async function revertClientImport(tenantId: string, userId: string, importId: string, reason: string) {
  if (!reason.trim()) throw new BarbersError("reasonRequired");
  const imp = await getImport(tenantId, importId);
  if (!imp || imp.kind !== "clients") throw new BarbersError("notFound");
  if (imp.status === "reverted") throw new BarbersError("importAlreadyReverted");
  const undo = imp.undo as ClientUndo;
  const ids = [...undo.created, ...undo.updated.map((u) => u.id)];
  const [clients, used] = await Promise.all([
    ids.length ? db.select({ id: barberClients.id, updatedAt: barberClients.updatedAt }).from(barberClients).where(and(eq(barberClients.tenantId, tenantId), inArray(barberClients.id, ids))) : [],
    undo.created.length
      ? Promise.all([
          db.select({ id: barberActivities.clientId }).from(barberActivities).where(and(eq(barberActivities.tenantId, tenantId), inArray(barberActivities.clientId, undo.created))).limit(1),
          db.select({ id: productCustomerSales.clientId }).from(productCustomerSales).where(and(eq(productCustomerSales.tenantId, tenantId), inArray(productCustomerSales.clientId, undo.created))).limit(1),
          db.select({ id: barberAppointments.clientId }).from(barberAppointments).where(and(eq(barberAppointments.tenantId, tenantId), inArray(barberAppointments.clientId, undo.created))).limit(1),
        ])
      : [[], [], []],
  ]);
  const stamp = new Date(undo.stamp).getTime();
  const editedSince = clients.some((c) => Math.abs(c.updatedAt.getTime() - stamp) > 1000);
  if (used.some((r) => r.length > 0) || editedSince) throw new BarbersError("importNotRevertible");

  await db.batch([
    ...(undo.created.length ? [db.delete(barberClients).where(and(eq(barberClients.tenantId, tenantId), inArray(barberClients.id, undo.created)))] : []),
    ...undo.updated.map((u) =>
      db
        .update(barberClients)
        .set({ ...u.previous, updatedAt: new Date() })
        .where(and(eq(barberClients.tenantId, tenantId), eq(barberClients.id, u.id)))
    ),
    db
      .update(barberBulkImports)
      .set({ status: "reverted", revertedAt: new Date(), revertedBy: userId, revertReason: reason.trim() })
      .where(and(eq(barberBulkImports.tenantId, tenantId), eq(barberBulkImports.id, importId))),
  ] as unknown as Parameters<typeof db.batch>[0]);
  return { created: undo.created.length, updated: undo.updated.length };
}
