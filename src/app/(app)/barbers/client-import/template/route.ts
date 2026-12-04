import { getTranslations } from "next-intl/server";
import { importRouteTenant, xlsxResponse } from "@/services/barbers/import-routes";
import { clientTemplate } from "@/services/barbers/client-import";
import { CLIENT_FIELDS, type ClientField } from "@/lib/barbers/client-import";

export const dynamic = "force-dynamic";

/** GET → the official client template (.xlsx), one column per field. */
export async function GET() {
  const ctx = await importRouteTenant();
  if ("error" in ctx) return ctx.error;
  const t = await getTranslations("barbers.clientImport");
  const headers = Object.fromEntries(CLIENT_FIELDS.map((f) => [f.key, t(`field.${f.key}`)])) as Record<ClientField, string>;
  return xlsxResponse(clientTemplate(headers, t("templateSheet")), "clients.xlsx", `${t("templateFileName")}.xlsx`);
}
