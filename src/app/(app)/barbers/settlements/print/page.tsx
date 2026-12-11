import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireTenant } from "@/services/tenants";
import { getReceipts, type ReceiptItem } from "@/services/barbers/receipts";
import { ivaTreatment } from "@/services/barbers/receipt-labels";
import { fortnightOf, parseFortnightKey } from "@/lib/barbers/settlement";
import { settlementDocLines } from "@/lib/barbers/settlement-document";
import { fmtDay, todayBusinessDate } from "@/lib/barbers/dates";
import { parseVersion } from "../_lib/closing-status";
import { fmtColones } from "@/lib/barbers/currency";
import PrintButton from "../_components/print-button";
import { getBranding } from "@/services/branding";

export const dynamic = "force-dynamic";

/**
 * Printable individual receipts ("comprobante individual de liquidación",
 * NOURA reconciliation §10): one page per professional, or one with
 * ?barber=. "Save as PDF" from the print dialog is the PDF. Same figures
 * and lines as the Excel receipt (lib/barbers/settlement-document.ts).
 */
export default async function SettlementPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; barber?: string; version?: string }>;
}) {
  const { period, barber, version } = await searchParams;
  const [tenant, t] = await Promise.all([requireTenant(), getTranslations("barbers")]);
  const fortnight = parseFortnightKey(period) ?? fortnightOf(todayBusinessDate());
  const [{ effective, closing, receipts, status }, brand] = await Promise.all([
    getReceipts(tenant.id, fortnight, parseVersion(version)),
    getBranding(tenant.id),
  ]);

  const selected = barber ? receipts.filter((d) => d.barberId === barber) : receipts;
  if (barber && selected.length === 0) notFound();

  const periodLabel = `${t(fortnight.half === 1 ? "settlements.firstHalf" : "settlements.secondHalf")} · ${fmtDay(fortnight.from)} – ${fmtDay(fortnight.to)}`;
  const statusLabel = t(`receipt.status.${status}`);

  const Items = ({ title, items }: { title: string; items: ReceiptItem[] }) =>
    items.length === 0 ? null : (
      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</p>
        <table className="mt-1 w-full text-xs">
          <tbody>
            {items.map((i, n) => (
              <tr key={n} className="border-t border-zinc-100 dark:border-zinc-800 print:border-zinc-200">
                <td className="w-24 py-1 tabular-nums">{fmtDay(i.date)}</td>
                <td className="py-1">{i.description || "—"}</td>
                <td className="py-1 text-right tabular-nums">−{fmtColones(i.amount)}</td>
              </tr>
            ))}
            <tr className="border-t border-zinc-200 font-semibold dark:border-zinc-700 print:border-zinc-300">
              <td className="py-1" colSpan={2}>{t("receipt.sections.total")}</td>
              <td className="py-1 text-right tabular-nums">−{fmtColones(items.reduce((n, i) => n + i.amount, 0))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-10 print:max-w-none print:gap-0 print:p-0">
      <div className="flex items-center justify-between gap-4 print:hidden">
        <p className="text-sm text-zinc-500">{t("settlementDoc.printHint", { count: selected.length })}</p>
        <PrintButton />
      </div>

      {status !== "approved" && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300 print:hidden">
          {t(closing ? "receipt.notApprovedWarning" : "settlementDoc.notClosedWarning")}
        </p>
      )}

      {selected.map((d) => (
        <section
          key={d.barberId}
          className="rounded-2xl border border-zinc-200 bg-white p-8 text-black break-after-page dark:border-zinc-800 dark:bg-zinc-950 dark:text-white print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black last:break-after-auto"
        >
          <header className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800 print:border-zinc-300">
            <div>
              {brand.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- tenant logo from Blob
                <img src={brand.logoUrl} alt={brand.displayName ?? tenant.name} className="mb-2 h-10 max-w-40 object-contain" />
              )}
              <p className="text-xs uppercase tracking-wide text-zinc-500">{brand.displayName ?? tenant.name}</p>
              <h1 className="mt-1 text-xl font-semibold">{t("receipt.heading")}</h1>
              <p className="text-sm text-zinc-500">{periodLabel}</p>
            </div>
            <div className="text-right text-xs">
              <p className="font-mono font-semibold">{d.number ?? t("receipt.draft")}</p>
              <p className="mt-1 inline-block rounded border border-zinc-300 px-1.5 py-0.5 uppercase tracking-wide">{statusLabel}</p>
            </div>
          </header>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 py-4 text-sm">
            <dt className="text-zinc-500">{t("receipt.field.name")}</dt>
            <dd className="font-medium">{d.barberName}</dd>
            <dt className="text-zinc-500">{t("receipt.field.idNumber")}</dt>
            <dd>{d.idNumber ?? "—"}</dd>
            <dt className="text-zinc-500">{t("receipt.field.specialty")}</dt>
            <dd>{d.specialty ?? "—"}</dd>
            <dt className="text-zinc-500">{t("receipt.field.bank")}</dt>
            <dd>{d.bankName ?? "—"}</dd>
            <dt className="text-zinc-500">{t("receipt.field.iban")}</dt>
            <dd className="font-mono text-xs leading-5">{d.iban ?? "—"}</dd>
            <dt className="text-zinc-500">{t("receipt.field.ivaTreatment")}</dt>
            <dd>{ivaTreatment(t, d)}</dd>
            <dt className="text-zinc-500">{t("receipt.field.services")}</dt>
            <dd>{d.serviceCount}</dd>
            <dt className="text-zinc-500">{t("receipt.field.days")}</dt>
            <dd>{d.daysWorked}</dd>
          </dl>

          <table className="w-full text-sm">
            <tbody>
              {settlementDocLines(d, "receipt").map((l) => (
                <tr key={l.key} className={`border-t border-zinc-100 dark:border-zinc-800 print:border-zinc-200 ${l.strong ? "text-base font-semibold" : ""} ${l.highlight ? "bg-amber-50 font-medium dark:bg-amber-950/40 print:bg-amber-50" : ""}`}>
                  <td className="w-6 py-2 text-zinc-400">{l.sign}</td>
                  <td className="py-2">
                    {t(`settlementDoc.line.${l.key}`)}
                    {l.key === "cardFee" && d.cardBase > 0 && (
                      <span className="ml-1 text-xs text-zinc-500">
                        ({fmtColones(d.cardBase)} × {d.cardRate != null ? `${Math.round(d.cardRate * 100000) / 1000}%` : "—"})
                      </span>
                    )}
                    {l.key === "maintenance" && d.daysWorked > 0 && l.amount > 0 && (
                      <span className="ml-1 text-xs text-zinc-500">
                        ({d.daysWorked} × {fmtColones(effective.settings.maintenanceDailyFee)})
                      </span>
                    )}
                    {l.key === "iva" && (
                      <span className="ml-1 text-xs text-zinc-500">
                        ({Math.round(effective.settings.ivaRate * 10000) / 100}%
                        {d.ivaInformative ? ` · ${t("settlementDoc.ivaInformative")}` : ""})
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right tabular-nums">{fmtColones(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Each deduction's origin, line by line (services on credit never folded into "others"). */}
          <Items title={t("receipt.sections.servicesReceived")} items={d.servicesReceivedItems} />
          <Items title={t("receipt.sections.productCredit")} items={d.productCreditItems} />
          <Items title={t("receipt.sections.vales")} items={d.valeItems} />

          {d.shortfall > 0 && (
            <p className="mt-4 text-sm text-amber-700 dark:text-amber-400 print:text-black">
              {t(d.shortfallToSalary ? "settlements.shortfallToSalary" : "settlements.shortfall", { amount: fmtColones(d.shortfall) })}
            </p>
          )}

          {effective.settings.invoiceEmail && (
            <p className="mt-6 text-sm">
              {t("settlementDoc.sendInvoiceTo")} <strong>{effective.settings.invoiceEmail}</strong>
            </p>
          )}
          <p className="mt-2 text-xs text-zinc-500">{t("settlementDoc.footer")}</p>
        </section>
      ))}
    </div>
  );
}
