"use server";

import { revalidatePath } from "next/cache";
import { put } from "@vercel/blob";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { auditBarbers, diffFields } from "@/services/barbers/audit";
import { barbersAction } from "@/services/barbers/action";
import { BarbersError } from "@/lib/barbers/errors";
import { getBranding, saveBranding } from "@/services/branding";
import { normalizeHex, type Branding } from "@/lib/branding";

const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

async function saveAudited(patch: Partial<Branding>) {
  const { userId, tenant } = await requireBarbersAccess(["configure"]);
  const before = await getBranding(tenant.id);
  const after = await saveBranding(tenant.id, userId, patch);
  const changes = diffFields(before, after, ["displayName", "logoUrl", "primaryColor", "secondaryColor"]);
  if (Object.keys(changes).length > 0) await auditBarbers(tenant.id, userId, "branding.updated", { changes });
  // The header and tabs of every page use it.
  revalidatePath("/", "layout");
}

/** Name and colours. An empty colour goes back to the neutral look. */
export async function saveBrandingAction(input: { displayName: string; primaryColor: string; secondaryColor: string }) {
  return barbersAction(async () => {
    const color = (v: string) => {
      if (!v.trim()) return null;
      const hex = normalizeHex(v);
      if (!hex) throw new BarbersError("invalidColor", { value: v });
      return hex;
    };
    await saveAudited({
      displayName: input.displayName.trim() || null,
      primaryColor: color(input.primaryColor),
      secondaryColor: color(input.secondaryColor),
    });
  });
}

/** Logo: PNG, JPG, WebP or SVG up to 2 MB. If the upload fails the current logo stays. */
export async function uploadLogoAction(formData: FormData) {
  return barbersAction(async () => {
    const { tenant } = await requireBarbersAccess(["configure"]);
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new BarbersError("logoInvalid");
    const ext = LOGO_TYPES[file.type];
    if (!ext) throw new BarbersError("logoInvalid");
    if (file.size > LOGO_MAX_BYTES) throw new BarbersError("logoTooLarge");
    const blob = await put(`branding/${tenant.id}/logo.${ext}`, file, { access: "public", addRandomSuffix: true, contentType: file.type });
    await saveAudited({ logoUrl: blob.url });
  });
}

export async function removeLogoAction() {
  return barbersAction(async () => {
    await saveAudited({ logoUrl: null });
  });
}
