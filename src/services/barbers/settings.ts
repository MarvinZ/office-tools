import { eq } from "drizzle-orm";
import { db } from "@/db";
import { barberSettings } from "@/db/schema";
import { BarbersError } from "@/lib/barbers/errors";

export type BarberSettings = {
  ivaRate: number; // 0.13
  maintenanceDailyFee: number; // ₡ per day worked
  cardFeeOnGross: boolean; // card fee on the IVA-included price (see schema)
  invoiceEmail: string | null; // "send your electronic invoice to", on settlements
  maxCashierDiscountRate: number; // largest discount a cashier may give on a service line (0.10)
};

/**
 * The tenant's shop-wide settlement settings. The row is created with the
 * schema defaults (13% IVA, ₡1,000/day maintenance) the first time it's read,
 * so callers never deal with a "not configured" state.
 */
export async function getBarberSettings(tenantId: string): Promise<BarberSettings> {
  let [row] = await db.select().from(barberSettings).where(eq(barberSettings.tenantId, tenantId)).limit(1);
  if (!row) {
    await db.insert(barberSettings).values({ tenantId }).onConflictDoNothing();
    [row] = await db.select().from(barberSettings).where(eq(barberSettings.tenantId, tenantId)).limit(1);
  }
  return {
    ivaRate: parseFloat(row.ivaRate),
    maintenanceDailyFee: parseFloat(row.maintenanceDailyFee),
    cardFeeOnGross: row.cardFeeOnGross,
    invoiceEmail: row.invoiceEmail,
    maxCashierDiscountRate: parseFloat(row.maxCashierDiscountRate),
  };
}

export async function updateBarberSettings(
  tenantId: string,
  updatedBy: string,
  data: BarberSettings
): Promise<BarberSettings> {
  if (!Number.isFinite(data.ivaRate) || data.ivaRate < 0 || data.ivaRate >= 1) {
    throw new BarbersError("ivaRateRange");
  }
  if (!Number.isFinite(data.maintenanceDailyFee) || data.maintenanceDailyFee < 0) {
    throw new BarbersError("maintenanceFeeNegative");
  }

  if (!Number.isFinite(data.maxCashierDiscountRate) || data.maxCashierDiscountRate < 0 || data.maxCashierDiscountRate > 1) {
    throw new BarbersError("discountLimitRange");
  }
  const invoiceEmail = data.invoiceEmail?.trim() || null;
  if (invoiceEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoiceEmail)) {
    throw new BarbersError("invalidEmail");
  }

  const values = {
    ivaRate: String(data.ivaRate),
    maintenanceDailyFee: String(data.maintenanceDailyFee),
    cardFeeOnGross: data.cardFeeOnGross,
    invoiceEmail,
    maxCashierDiscountRate: String(data.maxCashierDiscountRate),
    updatedBy,
    updatedAt: new Date(),
  };
  await db
    .insert(barberSettings)
    .values({ tenantId, ...values })
    .onConflictDoUpdate({ target: barberSettings.tenantId, set: values });

  return { ...data, invoiceEmail };
}
