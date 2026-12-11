"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { barbersAction } from "@/services/barbers/action";
import { auditBarbers } from "@/services/barbers/audit";
import { applyPhysicalCount, recordStockChange, setMinStock } from "@/services/barbers/inventory";
import type { StockChange } from "@/lib/barbers/inventory";

/** Hand-made stock changes: admins only (configure). */

export async function recordStockChangeAction(change: StockChange) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    const r = await recordStockChange(tenant.id, userId, change);
    await auditBarbers(tenant.id, userId, "inventory.changed", {
      entityId: change.productId,
      summary: { kind: change.kind, product: r.product, quantity: change.quantity, location: r.to ? `${r.from} → ${r.to}` : r.from },
      reason: [change.reason, change.note?.trim()].filter(Boolean).join(" · ") || null,
    });
    revalidatePath("/barbers/inventory");
  });
}

export async function setMinStockAction(productId: string, locationId: string, minStock: number | null) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    await setMinStock(tenant.id, productId, locationId, minStock);
    await auditBarbers(tenant.id, userId, "inventory.minStock", { entityId: productId, summary: { minStock: minStock ?? "—" } });
    revalidatePath("/barbers/inventory");
  });
}

/** Confirm a physical count at a location: differences become count corrections (admins). */
export async function applyPhysicalCountAction(locationId: string, counts: { productId: string; counted: number }[]) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    const r = await applyPhysicalCount(tenant.id, userId, locationId, counts);
    if (r.adjusted > 0) {
      await auditBarbers(tenant.id, userId, "inventory.counted", {
        entityId: locationId,
        summary: { products: counts.length, adjusted: r.adjusted, units: r.diffs.reduce((n, d) => n + d.difference, 0) },
      });
    }
    revalidatePath("/barbers/inventory");
    return { adjusted: r.adjusted };
  });
}
