import { getTranslations } from "next-intl/server";
import { CheckCircle2, XCircle } from "lucide-react";
import type { ClosingCheck } from "@/lib/barbers/closing-checks";
import { fmtColones } from "@/lib/barbers/currency";
import { fmtDay } from "@/lib/barbers/dates";

/**
 * The checks a fortnight must pass before closing (Brayan, Dec 2026), each
 * with what failed. Live while open; the stored result once closed.
 */
export default async function ClosingChecksPanel({ checks, closed }: { checks: ClosingCheck[]; closed: boolean }) {
  const t = await getTranslations("barbers.closingChecks");
  const failed = checks.filter((c) => !c.ok);

  function item(c: ClosingCheck, i: Record<string, string | number>): string {
    const money = (v: string | number) => fmtColones(Number(v));
    switch (c.code) {
      case "invoiceEquation":
        return t("item.invoiceEquation", { name: String(i.name), difference: money(i.difference) });
      case "totalsEquation":
        return i.what === "equation"
          ? t("item.totalsEquation", { difference: money(i.difference) })
          : t("item.totalsSum", { what: t(`field.${i.what}`), total: money(i.total), rows: money(i.rows) });
      case "noNegativePayments":
        return t("item.noNegativePayments", { name: String(i.name), invoice: money(i.invoice), transfer: money(i.transfer) });
      case "everyDayClosed":
        return fmtDay(String(i.date));
      case "registersClosed":
        return t("item.registersClosed", { date: fmtDay(String(i.date)), count: Number(i.count) });
      case "importsComplete":
        return t("item.importsComplete", {
          date: fmtDay(String(i.date)),
          linesNow: Number(i.linesNow),
          linesImported: Number(i.linesImported),
          problems: String(i.problems || "—"),
        });
      case "noPendingMethod":
        return t("item.noPendingMethod", { date: fmtDay(String(i.date)), name: String(i.barberName), amount: money(i.amount) });
      case "fixedRatesApplied":
        return t("item.fixedRatesApplied", { name: String(i.barberName), fixed: `${Math.round(Number(i.fixed) * 10000) / 100}%`, count: Number(i.count) });
      case "cardFeeRates":
        return t("item.cardFeeRates", {
          method: String(i.methodName),
          lineFee: `${Math.round(Number(i.lineFee) * 100000) / 1000}%`,
          methodFee: `${Math.round(Number(i.methodFee) * 100000) / 1000}%`,
          count: Number(i.count),
        });
    }
  }

  return (
    <section
      className={`flex flex-col gap-2 rounded-2xl border p-4 text-sm ${
        failed.length ? "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30" : "border-zinc-200 dark:border-zinc-800"
      }`}
    >
      <h2 className="font-semibold text-black dark:text-white">
        {failed.length ? t("titleFailed", { count: failed.length }) : t(closed ? "titleClosedOk" : "titleOk")}
      </h2>
      <ul className="flex flex-col gap-1.5">
        {checks.map((c) => (
          <li key={c.code} className="flex items-start gap-2">
            {c.ok ? (
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-label={t("ok")} />
            ) : (
              <XCircle size={15} className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" aria-label={t("failed")} />
            )}
            <div>
              <p className={c.ok ? "text-zinc-600 dark:text-zinc-300" : "font-medium text-black dark:text-white"}>{t(`check.${c.code}`)}</p>
              {!c.ok && (
                <ul className="mt-0.5 list-disc pl-4 text-xs text-zinc-600 dark:text-zinc-300">
                  {c.items.slice(0, 12).map((i, n) => (
                    <li key={n}>{item(c, i)}</li>
                  ))}
                  {c.items.length > 12 && <li>{t("more", { count: c.items.length - 12 })}</li>}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>
      {failed.length > 0 && !closed && <p className="text-xs text-zinc-600 dark:text-zinc-400">{t("blockedNote")}</p>}
    </section>
  );
}
