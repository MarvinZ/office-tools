import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { barberHeldOrders } from "@/db/schema";
import type { HeldCart } from "@/lib/barbers/held-orders";

export type HeldOrder = { id: string; label: string; cart: HeldCart; createdAt: Date };

export async function listHeldOrders(tenantId: string, locationId: string): Promise<HeldOrder[]> {
  const rows = await db
    .select({ id: barberHeldOrders.id, label: barberHeldOrders.label, cart: barberHeldOrders.cart, createdAt: barberHeldOrders.createdAt })
    .from(barberHeldOrders)
    .where(and(eq(barberHeldOrders.tenantId, tenantId), eq(barberHeldOrders.locationId, locationId)))
    .orderBy(desc(barberHeldOrders.createdAt));
  return rows.map((r) => ({ ...r, cart: r.cart as HeldCart }));
}

export async function createHeldOrder(tenantId: string, userId: string, locationId: string, label: string, cart: HeldCart) {
  const [row] = await db
    .insert(barberHeldOrders)
    .values({ id: crypto.randomUUID(), tenantId, locationId, label: label.slice(0, 120), cart, createdBy: userId })
    .returning({ id: barberHeldOrders.id, label: barberHeldOrders.label, createdAt: barberHeldOrders.createdAt });
  return { ...row, cart };
}

/** Removes it (resumed or discarded); returns its location, or null if it wasn't there. */
export async function deleteHeldOrder(tenantId: string, id: string): Promise<string | null> {
  const [row] = await db
    .delete(barberHeldOrders)
    .where(and(eq(barberHeldOrders.tenantId, tenantId), eq(barberHeldOrders.id, id)))
    .returning({ locationId: barberHeldOrders.locationId });
  return row?.locationId ?? null;
}

export async function getHeldOrderLocation(tenantId: string, id: string): Promise<string | null> {
  const [row] = await db
    .select({ locationId: barberHeldOrders.locationId })
    .from(barberHeldOrders)
    .where(and(eq(barberHeldOrders.tenantId, tenantId), eq(barberHeldOrders.id, id)));
  return row?.locationId ?? null;
}
