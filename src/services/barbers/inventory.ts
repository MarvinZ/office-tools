import { and, desc, eq, inArray, sql } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { locations, products, productStock, productStockMovements } from "@/db/schema";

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
  kind: "import_initial" | "import_add" | "import_count" | "sale" | "sale_reversal" | "import_revert";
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
