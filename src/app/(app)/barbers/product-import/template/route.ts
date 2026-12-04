import { getTranslations } from "next-intl/server";
import { importRouteTenant, xlsxResponse } from "@/services/barbers/import-routes";
import { productTemplate } from "@/services/barbers/product-import";
import { PRODUCT_FIELDS, type ProductField } from "@/lib/barbers/product-import";

export const dynamic = "force-dynamic";

/** GET → the official product & inventory template (.xlsx), one column per field. */
export async function GET() {
  const ctx = await importRouteTenant();
  if ("error" in ctx) return ctx.error;
  const t = await getTranslations("barbers.productImport");
  const headers = Object.fromEntries(PRODUCT_FIELDS.map((f) => [f.key, t(`field.${f.key}`)])) as Record<ProductField, string>;
  return xlsxResponse(productTemplate(headers, t("templateSheet")), "products.xlsx", `${t("templateFileName")}.xlsx`);
}
