"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { barbersAction } from "@/services/barbers/action";
import { auditBarbers } from "@/services/barbers/audit";
import { describeFile, readImportForm } from "@/services/barbers/bulk-imports";
import { applyClientImport, previewClientImportView, revertClientImport, type ClientImportOptions } from "@/services/barbers/client-import";
import { CLIENT_FIELDS } from "@/lib/barbers/client-import";

/** Admins only (configure area), checked on every action — not just by the page. */

export async function describeClientFileAction(fd: FormData) {
  return barbersAction(async () => {
    await requireBarbersAccess(["configure"]);
    const { bytes, fileName } = await readImportForm(fd);
    return describeFile(bytes, fileName, CLIENT_FIELDS);
  });
}

/** What the import would do; writes nothing. */
export async function previewClientImportAction(fd: FormData) {
  return barbersAction(async () => {
    const { tenant } = await requireBarbersAccess(["configure"]);
    const { bytes, fileName, options } = await readImportForm<ClientImportOptions>(fd);
    return previewClientImportView(tenant.id, bytes, fileName, options);
  });
}

export async function applyClientImportAction(fd: FormData) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    const { bytes, fileName, options } = await readImportForm<ClientImportOptions>(fd);
    const result = await applyClientImport(tenant.id, userId, bytes, fileName, options);
    await auditBarbers(tenant.id, userId, "clients.imported", {
      entityId: result.id,
      summary: { file: fileName, created: result.counts.create, updated: result.counts.update + result.counts.merge, errors: result.counts.error },
    });
    revalidatePath("/barbers/client-import");
    revalidatePath("/barbers/clients");
    return result;
  });
}

export async function revertClientImportAction(id: string, reason: string) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    const result = await revertClientImport(tenant.id, userId, id, reason);
    await auditBarbers(tenant.id, userId, "clients.importReverted", { entityId: id, summary: result, reason: reason.trim() });
    revalidatePath("/barbers/client-import");
    revalidatePath("/barbers/clients");
    return result;
  });
}
