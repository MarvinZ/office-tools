import { and, desc, eq, inArray, sql } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { locations, products, productStock, productStockMovements } from "@/db/schema";
import { BarbersError } from "@/lib/barbers/errors";
import { countDifferences, stockChangeProblem, type StockChange } from "@/lib/barbers/inventory";

/**
 * Inventory (NOURA products & inventory, Dec 2026): stock per product and
 * location, and every movement that changed it. Sales take stock out in the
 * same batch that records them; deleting a sale puts it back; imports add,
 * set or revert it. The builders below return statements to put in a
 * db.batch together with the write that causes the movement.
 */

type Movement = {
  tenantId: string;
  productId: string;
  locationId: string;
  kind: "import_initial" | "import_add" | "import_count" | "sale" | "sale_reversal" | "import_revert" | "purchase" | "adjustment" | "transfer_out" | "transfer_in";
  userId: string;
  refId?: string | null;
  importId?: string | null;
  note?: string | null;
};

/** Add (or take out, negative) `delta` units. */
export function stockDeltaStatements(m: Movement & { delta: number }) {
  const delta = new Decimal(m.delta).toFixed(3);
  return [
    db
      .insert(productStock)
      .values({ tenantId: m.tenantId, productId: m.productId, locationId: m.locationId, quantity: delta })
      .onConflictDoUpdate({
        target: [productStock.tenantId, productStock.productId, productStock.locationId],
        set: { quantity: sql`${productStock.quantity} + ${delta}`, updatedAt: new Date() },
      }),
    movementStatement(m, delta),
  ];
}

/** Set the quantity (a physical count); the movement records the difference from `before`. */
export function stockSetStatements(m: Movement & { before: number; after: number; minStock?: number | null }) {
  const after = new Decimal(m.after).toFixed(3);
  const minStock = m.minStock == null ? undefined : new Decimal(m.minStock).toFixed(3);
  return [
    db
      .insert(productStock)
      .values({ tenantId: m.tenantId, productId: m.productId, locationId: m.locationId, quantity: after, ...(minStock ? { minStock } : {}) })
      .onConflictDoUpdate({
        target: [productStock.tenantId, productStock.productId, productStock.locationId],
        set: { quantity: after, ...(minStock ? { minStock } : {}), updatedAt: new Date() },
      }),
    movementStatement(m, new Decimal(m.after).minus(m.before).toFixed(3)),
  ];
}

/** Only the minimum stock (no movement). */
export function minStockStatement(tenantId: string, productId: string, locationId: string, minStock: number) {
  const v = new Decimal(minStock).toFixed(3);
  return db
    .insert(productStock)
    .values({ tenantId, productId, locationId, minStock: v })
    .onConflictDoUpdate({ target: [productStock.tenantId, productStock.productId, productStock.locationId], set: { minStock: v, updatedAt: new Date() } });
}

function movementStatement(m: Movement, quantity: string) {
  return db.insert(productStockMovements).values({
    id: crypto.randomUUID(),
    tenantId: m.tenantId,
    productId: m.productId,
    locationId: m.locationId,
    kind: m.kind,
    quantity,
    refId: m.refId ?? null,
    importId: m.importId ?? null,
    note: m.note ?? null,
    createdBy: m.userId,
  });
}

/** productId → locationId → quantity on hand. */
export async function stockByProduct(tenantId: string, productIds?: string[]): Promise<Map<string, Record<string, number>>> {
  if (productIds && productIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(productStock)
    .where(and(eq(productStock.tenantId, tenantId), productIds ? inArray(productStock.productId, productIds) : undefined));
  const out = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const m = out.get(r.productId) ?? {};
    m[r.locationId] = Number(r.quantity);
    out.set(r.productId, m);
  }
  return out;
}

export type InventoryRow = {
  productId: string;
  name: string;
  sku: string | null;
  category: string | null;
  unit: string | null;
  status: string;
  locationId: string;
  locationName: string;
  quantity: number;
  minStock: number | null;
  low: boolean;
};

/** Stock rows (products that have stock at a location), lowest first relative to their minimum. */
export async function listInventory(tenantId: string, locationId?: string | null): Promise<InventoryRow[]> {
  const rows = await db
    .select({ s: productStock, p: products, locationName: locations.name })
    .from(productStock)
    .innerJoin(products, eq(products.id, productStock.productId))
    .innerJoin(locations, eq(locations.id, productStock.locationId))
    .where(and(eq(productStock.tenantId, tenantId), locationId ? eq(productStock.locationId, locationId) : undefined));
  return rows
    .map(({ s, p, locationName }) => {
      const quantity = Number(s.quantity);
      const minStock = s.minStock == null ? null : Number(s.minStock);
      return {
        productId: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category,
        unit: p.unit,
        status: p.status,
        locationId: s.locationId,
        locationName,
        quantity,
        minStock,
        low: quantity < 0 || (minStock != null && quantity <= minStock),
      };
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name) || a.locationName.localeCompare(b.locationName));
}

export async function listMovements(tenantId: string, filter: { productId?: string | null; limit?: number } = {}) {
  return db
    .select({
      id: productStockMovements.id,
      productId: productStockMovements.productId,
      productName: products.name,
      locationName: locations.name,
      kind: productStockMovements.kind,
      quantity: productStockMovements.quantity,
      importId: productStockMovements.importId,
      note: productStockMovements.note,
      createdBy: productStockMovements.createdBy,
      createdAt: productStockMovements.createdAt,
    })
    .from(productStockMovements)
    .innerJoin(products, eq(products.id, productStockMovements.productId))
    .innerJoin(locations, eq(locations.id, productStockMovements.locationId))
    .where(and(eq(productStockMovements.tenantId, tenantId), filter.productId ? eq(productStockMovements.productId, filter.productId) : undefined))
    .orderBy(desc(productStockMovements.createdAt))
    .limit(filter.limit ?? 100);
}

/**
 * A stock change made by hand (admins): a purchase received, an adjustment
 * (damaged, used in the salon, lost, count correction… reason required) or a
 * transfer between locations. Adjustments and transfers can't take a
 * location below zero. One batch: the stock and its movement(s).
 */
export async function recordStockChange(tenantId: string, userId: string, c: StockChange) {
  const early = stockChangeProblem(c, Infinity);
  if (early) throw new BarbersError(early.code, early.values);
  const locIds = [c.locationId, ...(c.kind === "transfer" ? [c.toLocationId!] : [])];
  const [[product], locs, stock] = await Promise.all([
    db.select({ id: products.id, name: products.name }).from(products).where(and(eq(products.tenantId, tenantId), eq(products.id, c.productId))).limit(1),
    db.select({ id: locations.id, name: locations.name }).from(locations).where(and(eq(locations.tenantId, tenantId), inArray(locations.id, locIds))),
    stockByProduct(tenantId, [c.productId]),
  ]);
  if (!product || locs.length !== locIds.length) throw new BarbersError("notFound");
  const onHand = stock.get(c.productId)?.[c.locationId] ?? 0;
  const problem = stockChangeProblem(c, onHand);
  if (problem) throw new BarbersError(problem.code, problem.values);

  const note = [c.kind === "adjustment" ? c.reason : null, c.note?.trim() || null].filter(Boolean).join(" · ") || null;
  const refId = crypto.randomUUID();
  const base = { tenantId, productId: c.productId, userId, refId, note };
  const statements =
    c.kind === "transfer"
      ? [
          ...stockDeltaStatements({ ...base, locationId: c.locationId, kind: "transfer_out", delta: -c.quantity }),
          ...stockDeltaStatements({ ...base, locationId: c.toLocationId!, kind: "transfer_in", delta: c.quantity }),
        ]
      : stockDeltaStatements({ ...base, locationId: c.locationId, kind: c.kind, delta: c.quantity });
  await db.batch(statements as unknown as Parameters<typeof db.batch>[0]);
  const name = new Map(locs.map((l) => [l.id, l.name]));
  return { product: product.name, from: name.get(c.locationId)!, to: c.toLocationId ? name.get(c.toLocationId)! : null, before: onHand };
}

/** The minimum for one product at one location (null clears it). */
export async function setMinStock(tenantId: string, productId: string, locationId: string, minStock: number | null) {
  if (minStock != null && (!Number.isFinite(minStock) || minStock < 0)) throw new BarbersError("quantityInvalid");
  const [[product], [location]] = await Promise.all([
    db.select({ id: products.id }).from(products).where(and(eq(products.tenantId, tenantId), eq(products.id, productId))).limit(1),
    db.select({ id: locations.id }).from(locations).where(and(eq(locations.tenantId, tenantId), eq(locations.id, locationId))).limit(1),
  ]);
  if (!product || !location) throw new BarbersError("notFound");
  if (minStock == null) {
    await db
      .update(productStock)
      .set({ minStock: null, updatedAt: new Date() })
      .where(and(eq(productStock.tenantId, tenantId), eq(productStock.productId, productId), eq(productStock.locationId, locationId)));
  } else {
    await minStockStatement(tenantId, productId, locationId, minStock);
  }
}

/** Every movement of one product at one location (for the per-product history). */
export async function productMovements(tenantId: string, productId: string, locationId: string) {
  const rows = await db
    .select({
      id: productStockMovements.id,
      createdAt: productStockMovements.createdAt,
      kind: productStockMovements.kind,
      quantity: productStockMovements.quantity,
      note: productStockMovements.note,
      createdBy: productStockMovements.createdBy,
    })
    .from(productStockMovements)
    .where(and(eq(productStockMovements.tenantId, tenantId), eq(productStockMovements.productId, productId), eq(productStockMovements.locationId, locationId)));
  return rows.map((r) => ({ ...r, quantity: Number(r.quantity) }));
}

/**
 * A physical count confirmed by an admin (master spec §10): each counted
 * product whose count differs from the stock right now gets a "count
 * correction" adjustment for the difference, all in one batch sharing a ref.
 * Computed against the stock at confirmation, so a sale made while counting
 * isn't overwritten.
 */
export async function applyPhysicalCount(
  tenantId: string,
  userId: string,
  locationId: string,
  counts: { productId: string; counted: number }[]
) {
  if (counts.some((c) => !Number.isFinite(c.counted) || c.counted < 0)) throw new BarbersError("quantityInvalid");
  const [loc] = await db.select({ id: locations.id }).from(locations).where(and(eq(locations.tenantId, tenantId), eq(locations.id, locationId))).limit(1);
  if (!loc) throw new BarbersError("notFound");
  const ids = [...new Set(counts.map((c) => c.productId))];
  if (ids.length === 0) throw new BarbersError("noRowsToImport");
  const owned = await db.select({ id: products.id }).from(products).where(and(eq(products.tenantId, tenantId), inArray(products.id, ids)));
  if (owned.length !== ids.length) throw new BarbersError("notFound");
  const stock = await stockByProduct(tenantId, ids);
  const diffs = countDifferences(counts.map((c) => ({ productId: c.productId, system: stock.get(c.productId)?.[locationId] ?? 0, counted: c.counted })));
  if (diffs.length === 0) return { adjusted: 0, diffs };
  const refId = crypto.randomUUID();
  const statements = diffs.flatMap((d) =>
    stockDeltaStatements({ tenantId, productId: d.productId, locationId, kind: "adjustment", delta: d.difference, userId, refId, note: "countCorrection · physicalCount" })
  );
  await db.batch(statements as unknown as Parameters<typeof db.batch>[0]);
  return { adjusted: diffs.length, diffs };
}
