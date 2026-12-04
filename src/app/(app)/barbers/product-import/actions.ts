"use server";

import { revalidatePath } from "next/cache";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { barbersAction } from "@/services/barbers/action";
import { auditBarbers } from "@/services/barbers/audit";
import { describeFile, readImportForm } from "@/services/barbers/bulk-imports";
import { applyProductImport, previewProductImportView, revertProductImport, type ProductImportOptions } from "@/services/barbers/product-import";
import { PRODUCT_FIELDS, PRODUCT_IMPORT_MODES } from "@/lib/barbers/product-import";
import { BarbersError } from "@/lib/barbers/errors";

/** Admins only (configure area), checked on every action — not just by the page. */

export async function describeProductFileAction(fd: FormData) {
  return barbersAction(async () => {
    await requireBarbersAccess(["configure"]);
    const { bytes, fileName } = await readImportForm(fd);
    return describeFile(bytes, fileName, PRODUCT_FIELDS);
  });
}

/** What the import would do; writes nothing. */
export async function previewProductImportAction(fd: FormData) {
  return barbersAction(async () => {
    const { tenant } = await requireBarbersAccess(["configure"]);
    const { bytes, fileName, options } = await readImportForm<ProductImportOptions>(fd);
    if (!PRODUCT_IMPORT_MODES.includes(options.mode)) throw new BarbersError("chooseImportMode");
    return previewProductImportView(tenant.id, bytes, fileName, options);
  });
}

export async function applyProductImportAction(fd: FormData) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    const { bytes, fileName, options } = await readImportForm<ProductImportOptions>(fd);
    if (!PRODUCT_IMPORT_MODES.includes(options.mode)) throw new BarbersError("chooseImportMode");
    const result = await applyProductImport(tenant.id, userId, bytes, fileName, options);
    await auditBarbers(tenant.id, userId, "products.imported", {
      entityId: result.id,
      summary: { file: fileName, mode: options.mode, created: result.counts.create, updated: result.counts.update, added: result.counts.add, counted: result.counts.count, errors: result.counts.error },
    });
    revalidatePath("/barbers/product-import");
    revalidatePath("/barbers/products");
    revalidatePath("/barbers/inventory");
    return result;
  });
}

export async function revertProductImportAction(id: string, reason: string) {
  return barbersAction(async () => {
    const { tenant, userId } = await requireBarbersAccess(["configure"]);
    const result = await revertProductImport(tenant.id, userId, id, reason);
    await auditBarbers(tenant.id, userId, "products.importReverted", { entityId: id, summary: result, reason: reason.trim() });
    revalidatePath("/barbers/product-import");
    revalidatePath("/barbers/products");
    revalidatePath("/barbers/inventory");
    return result;
  });
}
