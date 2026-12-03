"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { requireTenant } from "@/services/tenants";
import { closeFortnight, createCarryOver, deleteCarryOver, reopenFortnight } from "@/services/barbers/settlements";
import { auditBarbers } from "@/services/barbers/audit";
import { parseFortnightKey } from "@/lib/barbers/settlement";
import { BarbersError } from "@/lib/barbers/errors";
import { barbersAction } from "@/services/barbers/action";

/** Closing, reopening and carry-overs change what gets paid ("settle": admins). */
async function requireAdmin() {
  const { userId } = await requireBarbersAccess(["settle"]);
  return userId;
}

function fortnightFrom(period: string) {
  const fortnight = parseFortnightKey(period);
  if (!fortnight) throw new BarbersError("invalidDate");
  return fortnight;
}

/** `exceptionReason`: required only when a closing check fails (documented, shown with the closing). */
export async function closeFortnightAction(period: string, exceptionReason?: string) {
  return barbersAction(async () => {
    const [userId, tenant] = await Promise.all([requireAdmin(), requireTenant()]);
    const { version, totalTransfer, checks, exception } = await closeFortnight(tenant.id, userId, fortnightFrom(period), exceptionReason);
    const failed = checks.filter((c) => !c.ok).map((c) => c.code).join(", ");
    await auditBarbers(tenant.id, userId, "fortnight.closed", {
      entityId: period,
      summary: { period, version, totalTransfer, ...(failed ? { failedChecks: failed } : {}) },
      reason: exception,
    });
    revalidatePath("/barbers/settlements");
  });
}

export async function reopenFortnightAction(period: string, reason: string) {
  return barbersAction(async () => {
    const [userId, tenant] = await Promise.all([requireAdmin(), requireTenant()]);
    const version = await reopenFortnight(tenant.id, userId, fortnightFrom(period), reason);
    await auditBarbers(tenant.id, userId, "fortnight.reopened", { entityId: period, summary: { period, version }, reason });
    revalidatePath("/barbers/settlements");
  });
}

export async function carryOverAction(period: string, barberId: string, amount: number) {
  return barbersAction(async () => {
    const [userId, tenant] = await Promise.all([requireAdmin(), requireTenant()]);
    await createCarryOver(tenant.id, userId, fortnightFrom(period), barberId, amount);
    await auditBarbers(tenant.id, userId, "carryOver.created", { barberId, entityId: period, summary: { period, amount } });
    revalidatePath("/barbers/settlements");
  });
}

export async function undoCarryOverAction(period: string, barberId: string) {
  return barbersAction(async () => {
    const [userId, tenant] = await Promise.all([requireAdmin(), requireTenant()]);
    const amount = await deleteCarryOver(tenant.id, fortnightFrom(period), barberId);
    if (amount != null) {
      await auditBarbers(tenant.id, userId, "carryOver.deleted", { barberId, entityId: period, summary: { period, amount } });
    }
    revalidatePath("/barbers/settlements");
  });
}
