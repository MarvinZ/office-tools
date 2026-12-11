import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenantBranding } from "@/db/schema";
import { EMPTY_BRANDING, type Branding } from "@/lib/branding";

/** The tenant's company look (once per request). No row = neutral look. */
export const getBranding = cache(async (tenantId: string): Promise<Branding> => {
  const [row] = await db.select().from(tenantBranding).where(eq(tenantBranding.tenantId, tenantId)).limit(1);
  if (!row) return EMPTY_BRANDING;
  return { displayName: row.displayName, logoUrl: row.logoUrl, primaryColor: row.primaryColor, secondaryColor: row.secondaryColor };
});

/** Writes the given fields (others kept). Values must already be validated. */
export async function saveBranding(tenantId: string, userId: string, patch: Partial<Branding>): Promise<Branding> {
  const now = new Date();
  await db
    .insert(tenantBranding)
    .values({ tenantId, ...patch, updatedBy: userId, updatedAt: now })
    .onConflictDoUpdate({ target: tenantBranding.tenantId, set: { ...patch, updatedBy: userId, updatedAt: now } });
  const [row] = await db.select().from(tenantBranding).where(eq(tenantBranding.tenantId, tenantId)).limit(1);
  return { displayName: row.displayName, logoUrl: row.logoUrl, primaryColor: row.primaryColor, secondaryColor: row.secondaryColor };
}
