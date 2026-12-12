import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import * as XLSX from "xlsx";
import Decimal from "decimal.js";
import { db } from "@/db";
import { barberBulkImports, productCustomerSales, products, productSales, productStock, productStockMovements } from "@/db/schema";
import {
  PRODUCT_FIELDS,
  planProductImport,
  type ExistingProduct,
  type ProductDuplicateAction,
  type ProductField,
  type ProductImportMode,
  type ProductInfo,
  type ProductPlan,
} from "@/lib/barbers/product-import";
import type { ColumnMapping } from "@/lib/barbers/bulk-import";
import { BarbersError } from "@/lib/barbers/errors";
import { listLocations } from "./locations";
import { assertFileNotImported, fileHash, getImport, readSheet, type StoredRow } from "./bulk-imports";
import { showValue, type ImportPreview } from "@/lib/barbers/import-display";
import { minStockStatement, stockByProduct, stockSetStatements, stockDeltaStatements } from "./inventory";

/**
 * Products & inventory bulk import (NOURA, Dec 2026). Planning is pure
 * (lib/barbers/product-import.ts); this loads the catalog and stock, writes
 * the plan in one batch with a stock movement per change, and can revert it
 * while nothing later touched the same products.
 */

export type ProductImportOptions = {
  mapping: ColumnMapping<ProductField>;
  mode: ProductImportMode;
  locationId: string | null;
  updateStock: boolean;
  decisions: Record<number, ProductDuplicateAction>;
  defaultAction: ProductDuplicateAction;
};

export function productTemplate(headers: Record<ProductField, string>, sheetName: string): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([PRODUCT_FIELDS.map((f) => headers[f.key])]);
  ws["!cols"] = PRODUCT_FIELDS.map(() => ({ wch: 18 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

const num = (v: string | null) => (v == null ? null : Number(v));

async function loadExisting(tenantId: string): Promise<ExistingProduct[]> {
  const [rows, stock] = await Promise.all([db.select().from(products).where(eq(products.tenantId, tenantId)), stockByProduct(tenantId)]);
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    internalCode: p.internalCode,
    barcode: p.barcode,
    description: p.description,
    category: p.category,
    brand: p.brand,
    supplier: p.supplier,
    cost: num(p.cost),
    price: num(p.price),
    cardPrice: num(p.cardPrice),
    collaboratorPrice: num(p.collaboratorPrice),
    commissionAmount: num(p.commissionAmount),
    chargesIva: p.chargesIva,
    unit: p.unit,
    status: p.status,
    stock: stock.get(p.id) ?? {},
  }));
}

export async function previewProductImport(tenantId: string, bytes: ArrayBuffer, fileName: string, o: ProductImportOptions): Promise<ProductPlan> {
  await assertFileNotImported(tenantId, "products", bytes);
  return (await planWithContext(tenantId, bytes, fileName, o)).plan;
}

/** The plan as the preview table shows it (matched product names, current → new values). */
export async function previewProductImportView(tenantId: string, bytes: ArrayBuffer, fileName: string, o: ProductImportOptions): Promise<ImportPreview> {
  await assertFileNotImported(tenantId, "products", bytes);
  const { plan, existing } = await planWithContext(tenantId, bytes, fileName, o);
  const names = new Map(existing.map((p) => [p.id, p.name ?? ""]));
  const fieldOf: Record<string, string> = { commissionAmount: "commission" };
  return {
    counts: plan.counts,
    rows: plan.rows.map((r) => ({
      row: r.row,
      action: r.action,
      name: r.info.name ?? r.info.sku ?? r.info.barcode ?? r.info.internalCode ?? "",
      match: r.productId ? { name: names.get(r.productId) ?? "", by: r.matchedBy ? [r.matchedBy] : [] } : null,
      decidable: !!r.productId && o.mode === "new" && r.action !== "error",
      issues: r.issues,
      changes: Object.entries(r.changes).map(([field, pair]) => ({ field: fieldOf[field] ?? field, from: showValue(pair![0]), to: showValue(pair![1]) })),
      stock: r.stock,
    })),
  };
}

async function planWithContext(tenantId: string, bytes: ArrayBuffer, fileName: string, o: ProductImportOptions) {
  const [existing, locations] = await Promise.all([loadExisting(tenantId), listLocations(tenantId)]);
  const plan = planProductImport({
    sheet: readSheet(bytes, fileName),
    mapping: o.mapping,
    mode: o.mode,
    locationId: o.locationId,
    updateStock: o.updateStock,
    existing,
    locations: locations.filter((l) => l.status === "active").map((l) => ({ id: l.id, name: l.name })),
    decisions: o.decisions,
    defaultAction: o.defaultAction,
  });
  return { plan, existing };
}

/** Catalog columns of a product row from the import's info (only the given values). */
function productColumns(info: Partial<ProductInfo>) {
  const out: Partial<typeof products.$inferInsert> = {};
  const money = (v: number | null | undefined) => (v == null ? undefined : new Decimal(v).toFixed(2));
  if (info.name != null) out.name = info.name;
  for (const k of ["sku", "internalCode", "barcode", "description", "category", "brand", "supplier", "unit"] as const) if (info[k] != null) out[k] = info[k]!;
  if (info.cost != null) out.cost = money(info.cost);
  if (info.price != null) out.price = money(info.price);
  if (info.cardPrice != null) out.cardPrice = money(info.cardPrice);
  if (info.collaboratorPrice != null) out.collaboratorPrice = money(info.collaboratorPrice);
  if (info.commissionAmount != null) out.commissionAmount = money(info.commissionAmount);
  if (info.chargesIva != null) out.chargesIva = info.chargesIva;
  if (info.status != null) out.status = info.status;
  return out;
}

type ProductUndo = {
  created: string[];
  updated: { id: string; previous: Record<string, unknown> }[];
  /** Stock before the import, per touched product+location. */
  stock: { productId: string; locationId: string; before: number }[];
  stamp: string;
};

export async function applyProductImport(
  tenantId: string,
  userId: string,
  bytes: ArrayBuffer,
  fileName: string,
  o: ProductImportOptions
): Promise<{ id: string; counts: ProductPlan["counts"] }> {
  const plan = await previewProductImport(tenantId, bytes, fileName, o);
  const writes = plan.rows.filter((r) => ["create", "update", "add", "count"].includes(r.action));
  if (writes.length === 0) throw new BarbersError("noRowsToImport");
  const importId = crypto.randomUUID();
  const stamp = new Date();
  const undo: ProductUndo = { created: [], updated: [], stock: [], stamp: stamp.toISOString() };
  const statements: unknown[] = [];
  const kindOf = { create: "import_initial", add: "import_add", count: "import_count", update: "import_count" } as const;

  for (const r of writes) {
    let productId = r.productId;
    if (r.action === "create") {
      productId = crypto.randomUUID();
      undo.created.push(productId);
      statements.push(
        db.insert(products).values({
          id: productId,
          tenantId,
          ...productColumns(r.info),
          name: r.info.name!,
          price: new Decimal(r.info.price!).toFixed(2),
          createdBy: userId,
          createdAt: stamp,
          updatedAt: stamp,
        })
      );
    } else if (r.action === "update" && Object.keys(r.changes).length > 0) {
      undo.updated.push({ id: productId!, previous: productColumns(Object.fromEntries(Object.entries(r.changes).map(([k, [prev]]) => [k, prev]))) });
      statements.push(
        db
          .update(products)
          .set({ ...productColumns(Object.fromEntries(Object.entries(r.changes).map(([k, [, next]]) => [k, next]))), updatedAt: stamp })
          .where(and(eq(products.tenantId, tenantId), eq(products.id, productId!)))
      );
    }
    if (r.stock && r.locationId) {
      undo.stock.push({ productId: productId!, locationId: r.locationId, before: r.stock.before });
      const base = { tenantId, productId: productId!, locationId: r.locationId, userId, importId, kind: kindOf[r.action as keyof typeof kindOf] };
      statements.push(
        ...(r.action === "add"
          ? [...stockDeltaStatements({ ...base, delta: r.quantity ?? 0 }), ...(r.minStock != null ? [minStockStatement(tenantId, productId!, r.locationId, r.minStock)] : [])]
          : stockSetStatements({ ...base, before: r.stock.before, after: r.stock.after, minStock: r.minStock }))
      );
    } else if (r.minStock != null && r.locationId) {
      statements.push(minStockStatement(tenantId, productId!, r.locationId, r.minStock));
    }
  }

  const stored: StoredRow[] = plan.rows.map((r) => ({
    row: r.row,
    action: r.action,
    name: r.info.name ?? r.info.sku ?? r.info.barcode ?? "",
    issues: r.issues,
    values: { ...r.info, quantity: r.quantity, minStock: r.minStock, stockBefore: r.stock?.before ?? null, stockAfter: r.stock?.after ?? null },
  }));

  await db.batch([
    db.insert(barberBulkImports).values({
      id: importId,
      tenantId,
      kind: "products",
      fileName,
      fileHash: fileHash(bytes),
      locationId: o.locationId,
      mode: o.mode,
      counts: plan.counts,
      rows: stored,
      undo,
      createdBy: userId,
      createdAt: stamp,
    }),
    ...statements,
  ] as unknown as Parameters<typeof db.batch>[0]);
  return { id: importId, counts: plan.counts };
}

/**
 * Revert: only while no sale or other movement touched the same products and
 * locations after it, and nobody edited the products since. Created products
 * are deleted (with their stock); changed data and stock go back.
 */
export async function revertProductImport(tenantId: string, userId: string, importId: string, reason: string) {
  if (!reason.trim()) throw new BarbersError("reasonRequired");
  const imp = await getImport(tenantId, importId);
  if (!imp || imp.kind !== "products") throw new BarbersError("notFound");
  if (imp.status === "reverted") throw new BarbersError("importAlreadyReverted");
  const undo = imp.undo as ProductUndo;
  const touched = [...new Set([...undo.created, ...undo.updated.map((u) => u.id), ...undo.stock.map((s) => s.productId)])];
  const stamp = new Date(undo.stamp);

  const [laterMovements, sales, credit, edited] = await Promise.all([
    touched.length
      ? db
          .select({ id: productStockMovements.id })
          .from(productStockMovements)
          .where(
            and(
              eq(productStockMovements.tenantId, tenantId),
              inArray(productStockMovements.productId, touched),
              gt(productStockMovements.createdAt, stamp),
              or(isNull(productStockMovements.importId), ne(productStockMovements.importId, importId))
            )
          )
          .limit(1)
      : [],
    undo.created.length
      ? db.select({ id: productCustomerSales.id }).from(productCustomerSales).where(and(eq(productCustomerSales.tenantId, tenantId), inArray(productCustomerSales.productId, undo.created))).limit(1)
      : [],
    undo.created.length
      ? db.select({ id: productSales.id }).from(productSales).where(and(eq(productSales.tenantId, tenantId), inArray(productSales.productId, undo.created))).limit(1)
      : [],
    touched.length
      ? db.select({ id: products.id }).from(products).where(and(eq(products.tenantId, tenantId), inArray(products.id, touched), gt(products.updatedAt, new Date(stamp.getTime() + 1000)))).limit(1)
      : [],
  ]);
  if (laterMovements.length || sales.length || credit.length || edited.length) throw new BarbersError("importNotRevertible");

  const created = new Set(undo.created);
  await db.batch([
    db.delete(productStockMovements).where(and(eq(productStockMovements.tenantId, tenantId), eq(productStockMovements.importId, importId))),
    ...undo.stock
      .filter((s) => !created.has(s.productId))
      .map((s) =>
        db
          .update(productStock)
          .set({ quantity: new Decimal(s.before).toFixed(3), updatedAt: new Date() })
          .where(and(eq(productStock.tenantId, tenantId), eq(productStock.productId, s.productId), eq(productStock.locationId, s.locationId)))
      ),
    ...undo.updated.map((u) => db.update(products).set({ ...u.previous, updatedAt: new Date() }).where(and(eq(products.tenantId, tenantId), eq(products.id, u.id)))),
    ...(undo.created.length ? [db.delete(products).where(and(eq(products.tenantId, tenantId), inArray(products.id, undo.created)))] : []),
    db
      .update(barberBulkImports)
      .set({ status: "reverted", revertedAt: new Date(), revertedBy: userId, revertReason: reason.trim() })
      .where(and(eq(barberBulkImports.tenantId, tenantId), eq(barberBulkImports.id, importId))),
  ] as unknown as Parameters<typeof db.batch>[0]);
  return { created: undo.created.length, updated: undo.updated.length, stock: undo.stock.length };
}
