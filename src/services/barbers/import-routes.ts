import { getTranslations } from "next-intl/server";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { getMyBarbersRole } from "./roles";
import { can } from "@/lib/barbers/permissions";
import { listLocations } from "./locations";
import { errorsWorkbook, getImport, type StoredRow } from "./bulk-imports";

/**
 * Route handlers of the client and product imports (template, errors file).
 * Route handlers skip the layouts, so role, tenant and tool are checked here.
 */
export async function importRouteTenant() {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !can(me.role, "configure")) return { error: new Response("Forbidden", { status: 403 }) } as const;
  const tenant = await getCurrentTenant();
  if (!tenant) return { error: new Response("Unauthorized", { status: 401 }) } as const;
  if (!(await getAvailableTools(tenant)).includes("barbers")) return { error: new Response("Forbidden", { status: 403 }) } as const;
  return { tenant } as const;
}

export function xlsxResponse(body: Buffer, asciiName: string, fileName: string) {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}

/** GET handler body for `<import>/[id]/errors`: the rows that weren't written, with their causes. */
export async function importErrorsResponse(kind: "clients" | "products", id: string) {
  const ctx = await importRouteTenant();
  if ("error" in ctx) return ctx.error;
  const imp = await getImport(ctx.tenant.id, id);
  if (!imp || imp.kind !== kind) return new Response("Not found", { status: 404 });

  const t = await getTranslations("barbers.bulkImport");
  const tf = await getTranslations(kind === "clients" ? "barbers.clientImport" : "barbers.productImport");
  const field = (k: string) => {
    const key = `field.${k}`;
    if (tf.has(key)) return tf(key);
    return t.has(`extraColumn.${k}`) ? t(`extraColumn.${k}`) : k;
  };
  const locName = new Map((await listLocations(ctx.tenant.id)).map((l) => [l.id, l.name]));
  const rows = (imp.rows as StoredRow[]).map((r) => {
    const { locationId, ...values } = r.values;
    return locationId === undefined ? r : { ...r, values: { ...values, location: typeof locationId === "string" ? (locName.get(locationId) ?? locationId) : null } };
  });
  const body = errorsWorkbook(rows, {
    sheet: t("errorsSheet"),
    row: t("row"),
    name: t("name"),
    result: t("result"),
    causes: t("causes"),
    action: (a) => t(`action.${a}`),
    field,
    issue: (i) => t(`issue.${i.code}`, i.values ?? {}),
  });
  const base = imp.fileName.replace(/\.(xlsx|csv)$/i, "");
  return xlsxResponse(body, "errors.xlsx", `${t("errorsFileName")} - ${base}.xlsx`);
}
