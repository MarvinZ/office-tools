"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { setStaffDeductionsApplied } from "@/services/barbers/staff-deductions";
import { auditBarbers } from "@/services/barbers/audit";
import { barbersAction } from "@/services/barbers/action";
import { parseFortnightKey } from "@/lib/barbers/settlement";
import { BarbersError } from "@/lib/barbers/errors";

/** Mark a staff person's fortnight of deductions as applied to their pay (or undo). */
export async function setStaffDeductionsAppliedAction(period: string, barberId: string, applied: boolean, note?: string) {
  return barbersAction(async () => {
    const { userId, tenant } = await requireBarbersAccess(["settle"]);
    const fortnight = parseFortnightKey(period);
    if (!fortnight) throw new BarbersError("invalidDate");
    const { amount } = await setStaffDeductionsApplied(tenant.id, userId, fortnight, barberId, applied, note);
    await auditBarbers(tenant.id, userId, "staff.deductionsApplied", {
      barberId,
      entityId: period,
      summary: { period, amount },
      changes: { applied: [!applied, applied] },
      reason: note?.trim() || null,
    });
    revalidatePath("/barbers/staff");
  });
}
