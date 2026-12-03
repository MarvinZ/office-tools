"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { decideShortfall, type ShortfallDecision } from "@/services/barbers/cash-shortfalls";
import { auditBarbers } from "@/services/barbers/audit";
import { barbersAction } from "@/services/barbers/action";

/** Charge a shortfall to the shift's cashier, don't, or leave it pending (admins; note required). */
export async function decideShortfallAction(key: string, decision: ShortfallDecision, note: string) {
  return barbersAction(async () => {
    const { userId, tenant } = await requireBarbersAccess(["settle"]);
    const { amount, cashier, previous } = await decideShortfall(tenant.id, userId, key, decision, note);
    await auditBarbers(tenant.id, userId, "cash.shortfallDecision", {
      entityId: key,
      summary: { amount, cashier },
      changes: { decision: [previous, decision] },
      reason: note.trim(),
    });
    revalidatePath("/barbers/cash");
  });
}
