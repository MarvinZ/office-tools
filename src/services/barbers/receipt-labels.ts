import { getTranslations } from "next-intl/server";
import { fmtDay } from "@/lib/barbers/dates";
import type { Fortnight } from "@/lib/barbers/settlement";
import type { ReceiptLabels } from "@/lib/barbers/settlement-document";
import type { Receipt, ReceiptStatus } from "./receipts";

/** Translated labels for one person's receipt (Excel download, ZIP and email). */
export async function receiptLabels(business: string, fortnight: Fortnight, status: ReceiptStatus, r: Receipt): Promise<ReceiptLabels> {
  const t = await getTranslations("barbers");
  return {
    business,
    heading: t("receipt.heading"),
    period: `${t(fortnight.half === 1 ? "settlements.firstHalf" : "settlements.secondHalf")} · ${fmtDay(fortnight.from)} – ${fmtDay(fortnight.to)}`,
    status: t(`receipt.status.${status}`),
    draft: t("receipt.draft"),
    field: (k) => t(`receipt.field.${k}`),
    ivaTreatment: ivaTreatment(t, r),
    line: (k) => t(`settlementDoc.line.${k}`),
    card: { title: t("receipt.card.title"), base: t("receipt.card.base"), rate: t("receipt.card.rate"), amount: t("receipt.card.amount") },
    sections: {
      servicesReceived: t("receipt.sections.servicesReceived"),
      productCredit: t("receipt.sections.productCredit"),
      vales: t("receipt.sections.vales"),
      total: t("receipt.sections.total"),
    },
    fmtDay,
    footer: [t("settlementDoc.footer")],
  };
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** "IVA pagado", "IVA informativo (no se paga)" or "IVA sobre el 50 %…". */
export function ivaTreatment(t: Translate, r: Pick<Receipt, "ivaInformative" | "nonInvoiced">): string {
  if (r.ivaInformative) return t("receipt.iva.informative");
  if (r.nonInvoiced > 0) return t("receipt.iva.special");
  return t("receipt.iva.paid");
}

/** File-safe name for a person's receipt. */
export function receiptFileName(r: Pick<Receipt, "number" | "barberName">, period: string): string {
  const base = `${r.number ?? `BORRADOR-${period}`} ${r.barberName}`.replace(/[^\p{L}\p{N} ._-]/gu, "").trim();
  return `${base}.xlsx`;
}
