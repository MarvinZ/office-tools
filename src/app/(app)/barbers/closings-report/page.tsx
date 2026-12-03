import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { requireBarbersPage } from "@/services/barbers/roles";
import { getClosingsReport } from "@/services/barbers/closings-report";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { fmtDay, todayBusinessDate } from "@/lib/barbers/dates";
import { fmtColones } from "@/lib/barbers/currency";
import { filtersQuery, METHOD_FILTERS, parseReportFilters, RANGE_PRESETS, STATUS_FILTERS } from "@/lib/barbers/shift-report";
import PrintButton from "../settlements/_components/print-button";

export const dynamic = "force-dynamic";

/**
 * "Reporte consolidado de cierres" (NOURA reconciliation, Dec 2026): every
 * register shift in a range with quick ranges and filters, totals per
 * cashier, the cash available for deposit and warnings for missing or open
 * shifts. Each shift drills down to its closing.
 */
export default async function ClosingsReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/closings-report"]);
  const [params, t] = await Promise.all([searchParams, getTranslations("barbers.shiftReport")]);
  const f = parseReportFilters(params, todayBusinessDate());
  const report = await getClosingsReport(me, f);
  const locationName = new Map(report.locations.map((l) => [l.id, l.name]));
  const salesKey = f.method ?? "totalSales";

  const field = "rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  const num = "px-3 py-2 text-right tabular-nums";
  const diff = (d: number | null) =>
    d == null ? "—" : d > 0 ? t("missing", { amount: fmtColones(d) }) : d < 0 ? t("extra", { amount: fmtColones(-d) }) : t("balanced");
  const presetHref = (preset: string) => `?${filtersQuery({ ...f, preset: preset as typeof f.preset })}`;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 print:max-w-none print:py-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("reportTitle")}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {fmtDay(f.from)} – {fmtDay(f.to)} · {t("shiftCount", { count: report.shifts.length })}
          </p>
        </div>
        <div className="flex items-center gap-3 print:hidden">
          <a href={`/barbers/closings-report/export?${filtersQuery(f)}`} className="text-sm text-zinc-500 underline hover:text-black dark:hover:text-white">
            {t("excel")}
          </a>
          <PrintButton />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        {RANGE_PRESETS.map((p) => (
          <Link
            key={p}
            href={presetHref(p)}
            className={`rounded-full border px-3 py-1 text-xs ${f.preset === p ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-200 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300"}`}
          >
            {t(`preset.${p}`)}
          </Link>
        ))}
      </div>

      <form className="flex flex-wrap items-end gap-2 print:hidden">
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          {t("from")}
          <input type="date" name="from" defaultValue={f.from} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          {t("to")}
          <input type="date" name="to" defaultValue={f.to} className={field} />
        </label>
        <select name="locationId" defaultValue={f.locationId ?? ""} aria-label={t("location")} className={field}>
          <option value="">{t("allLocations")}</option>
          {report.locations.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <select name="cashier" defaultValue={f.cashier ?? ""} aria-label={t("cashier")} className={field}>
          <option value="">{t("allCashiers")}</option>
          {report.cashiers.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select name="shift" defaultValue={f.shiftNumber ?? ""} aria-label={t("shift")} className={field}>
          <option value="">{t("allShifts")}</option>
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>{t("shiftN", { n })}</option>
          ))}
        </select>
        <select name="method" defaultValue={f.method ?? ""} aria-label={t("method")} className={field}>
          <option value="">{t("allMethods")}</option>
          {METHOD_FILTERS.map((m) => (
            <option key={m} value={m}>{t(`concept.${m}`)}</option>
          ))}
        </select>
        <select name="status" defaultValue={f.status ?? ""} aria-label={t("status")} className={field}>
          <option value="">{t("allStatuses")}</option>
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>{t(`statusFilter.${s}`)}</option>
          ))}
        </select>
        <button className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white dark:bg-white dark:text-black">{t("show")}</button>
      </form>

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          [t(`concept.${salesKey}`), fmtColones(report.totals[salesKey])],
          [t("concept.netCash"), fmtColones(report.totals.netCash)],
          [t("concept.difference"), diff(report.totals.difference)],
          [t("availableForDeposit"), fmtColones(report.availableForDeposit)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <p className="text-xs text-zinc-500">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-black dark:text-white">{value}</p>
          </div>
        ))}
      </div>

      {report.warnings.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle size={16} /> {t("warningsTitle", { count: report.warnings.length })}
          </p>
          <ul className="mt-2 list-disc space-y-0.5 pl-6">
            {report.warnings.map((w, i) => (
              <li key={i}>
                {w.kind === "missing"
                  ? t("warningMissing", { date: fmtDay(w.date), location: locationName.get(w.locationId) ?? "" })
                  : t("warningOpen", { date: fmtDay(w.date), location: locationName.get(w.locationId) ?? "", n: w.shiftNumber, name: w.cashierName })}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-black dark:text-white">{t("byShift")}</h2>
        {report.shifts.length === 0 ? (
          <p className="text-sm text-zinc-400">{t("noShifts")}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 print:bg-white">
                  <th className={th}>{t("date")}</th>
                  <th className={th}>{t("location")}</th>
                  <th className={th}>{t("shift")}</th>
                  <th className={th}>{t("cashier")}</th>
                  <th className={`${th} text-right`}>{t(`concept.${salesKey}`)}</th>
                  <th className={`${th} text-right`}>{t("concept.expectedCash")}</th>
                  <th className={`${th} text-right`}>{t("concept.countedCash")}</th>
                  <th className={`${th} text-right`}>{t("concept.handedOver")}</th>
                  <th className={`${th} text-right`}>{t("concept.difference")}</th>
                </tr>
              </thead>
              <tbody>
                {report.shifts.map((s) => (
                  <tr key={s.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={`/barbers/register/day?date=${s.businessDate}&locationId=${s.locationId}`} className="underline decoration-dotted">
                        {fmtDay(s.businessDate)}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{s.locationName}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={`/barbers/register/${s.id}`} className="underline decoration-dotted">
                        {t("shiftN", { n: s.shiftNumber })}
                      </Link>
                      {s.status === "open" && <span className="ml-2 text-xs text-amber-600">{t("open")}</span>}
                    </td>
                    <td className="px-3 py-2">{s.cashierName}</td>
                    <td className={num}>{fmtColones(s[salesKey])}</td>
                    <td className={num}>{fmtColones(s.expectedCash)}</td>
                    <td className={num}>{s.countedCash == null ? "—" : fmtColones(s.countedCash)}</td>
                    <td className={num}>
                      {s.handedOver == null ? "—" : fmtColones(s.handedOver)}
                      {s.handedTo && <span className="block text-xs text-zinc-500">{t(`handedToOption.${s.handedTo}`)}</span>}
                    </td>
                    <td className={`${num} ${(s.difference ?? 0) > 0 ? "font-medium text-red-700 dark:text-red-400" : ""}`}>{diff(s.difference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {report.byCashier.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-black dark:text-white">{t("byCashier")}</h2>
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 print:bg-white">
                  <th className={th}>{t("cashier")}</th>
                  <th className={`${th} text-right`}>{t("shifts")}</th>
                  <th className={`${th} text-right`}>{t(`concept.${salesKey}`)}</th>
                  <th className={`${th} text-right`}>{t("concept.cash")}</th>
                  <th className={`${th} text-right`}>{t("concept.netCash")}</th>
                  <th className={`${th} text-right`}>{t("concept.handedOver")}</th>
                  <th className={`${th} text-right`}>{t("concept.difference")}</th>
                </tr>
              </thead>
              <tbody>
                {report.byCashier.map((c) => (
                  <tr key={c.cashierName} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                    <td className="px-3 py-2">{c.cashierName}</td>
                    <td className={num}>{c.shifts}</td>
                    <td className={num}>{fmtColones(c[salesKey])}</td>
                    <td className={num}>{fmtColones(c.cash)}</td>
                    <td className={num}>{fmtColones(c.netCash)}</td>
                    <td className={num}>{fmtColones(c.handedOver)}</td>
                    <td className={`${num} ${c.difference > 0 ? "font-medium text-red-700 dark:text-red-400" : ""}`}>{diff(c.difference)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="px-3 py-2">{t("total")}</td>
                  <td className={num}>{report.shifts.length}</td>
                  <td className={num}>{fmtColones(report.totals[salesKey])}</td>
                  <td className={num}>{fmtColones(report.totals.cash)}</td>
                  <td className={num}>{fmtColones(report.totals.netCash)}</td>
                  <td className={num}>{fmtColones(report.totals.handedOver)}</td>
                  <td className={num}>{diff(report.totals.difference)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-zinc-500">{t("depositFootnote")}</p>
        </section>
      )}
    </div>
  );
}
