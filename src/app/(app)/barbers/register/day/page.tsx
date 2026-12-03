import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { canUseLocation, requireBarbersPage } from "@/services/barbers/roles";
import { listLocations } from "@/services/barbers/locations";
import { getDayClosing } from "@/services/barbers/closings-report";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { fmtDay, isDateString, todayBusinessDate } from "@/lib/barbers/dates";
import { fmtColones } from "@/lib/barbers/currency";
import { consolidatedRows, sumFigures, type ShiftConcept } from "@/lib/barbers/shift-report";
import PrintButton from "../../settlements/_components/print-button";

export const dynamic = "force-dynamic";

/**
 * Daily consolidated closing (NOURA reconciliation, Dec 2026): every shift of
 * a day at one location side by side, plus the day's total, concept by
 * concept. Printable ("Save as PDF") and downloadable as Excel.
 */
export default async function DayClosingPage({ searchParams }: { searchParams: Promise<{ date?: string; locationId?: string }> }) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/register"]);
  const [params, t, allLocations] = await Promise.all([searchParams, getTranslations("barbers.shiftReport"), listLocations(me.tenant.id)]);
  const locations = allLocations.filter((l) => canUseLocation(me, l.id));
  const date = isDateString(params.date) ? params.date : todayBusinessDate();
  const location = locations.find((l) => l.id === params.locationId) ?? (locations.length === 1 ? locations[0] : null);
  const shifts = location ? await getDayClosing(me.tenant.id, location.id, date) : [];
  const rows = consolidatedRows(shifts);
  const total = sumFigures(shifts);
  const field = "rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
  const th = "px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-zinc-500";

  const cell = (key: ShiftConcept, v: number | null, voidedCount?: number) => {
    if (v == null) return "—";
    if (key === "difference") return v > 0 ? t("missing", { amount: fmtColones(v) }) : v < 0 ? t("extra", { amount: fmtColones(-v) }) : t("balanced");
    if (key === "voidedAmount" && voidedCount) return `${voidedCount} · ${fmtColones(v)}`;
    return fmtColones(v);
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 print:max-w-none print:py-0">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Link href={`/barbers/register${location ? `?locationId=${location.id}` : ""}`} className="text-sm text-zinc-500 hover:text-black dark:hover:text-white">
          {t("backToRegister")}
        </Link>
        <form className="flex flex-wrap items-end gap-2">
          <input type="date" name="date" defaultValue={date} aria-label={t("date")} className={field} />
          <select name="locationId" defaultValue={location?.id ?? ""} aria-label={t("location")} className={field}>
            {!location && <option value="">{t("chooseLocation")}</option>}
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          <button className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white dark:bg-white dark:text-black">{t("show")}</button>
        </form>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-zinc-500">{me.tenant.name}{location ? ` · ${location.name}` : ""}</p>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("dayTitle", { date: fmtDay(date) })}</h1>
        </div>
        {location && shifts.length > 0 && (
          <div className="flex items-center gap-3 print:hidden">
            <a href={`/barbers/register/day/export?date=${date}&locationId=${location.id}`} className="text-sm text-zinc-500 underline hover:text-black dark:hover:text-white">
              {t("excel")}
            </a>
            <PrintButton />
          </div>
        )}
      </header>

      {!location ? (
        <p className="text-sm text-zinc-500">{t("chooseLocation")}</p>
      ) : shifts.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("noShifts")}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 print:border-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 print:bg-white">
                  <th className={`${th} text-left`}>{t("conceptHeader")}</th>
                  {shifts.map((s) => (
                    <th key={s.id} className={th}>
                      <Link href={`/barbers/register/${s.id}`} className="underline decoration-dotted">
                        {t("shiftN", { n: s.shiftNumber })}
                      </Link>
                      <span className="block font-normal normal-case tracking-normal">
                        {s.cashierName}
                        {s.status === "open" ? ` · ${t("open")}` : ""}
                      </span>
                    </th>
                  ))}
                  <th className={th}>{t("dayTotal")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.key}
                    className={`border-b border-zinc-100 last:border-0 dark:border-zinc-800 ${r.key === "totalSales" || r.key === "netCash" || r.key === "difference" ? "font-semibold" : ""}`}
                  >
                    <td className="px-3 py-2 text-black dark:text-white">{t(`concept.${r.key}`)}</td>
                    {r.values.map((v, i) => (
                      <td key={shifts[i].id} className={`px-3 py-2 text-right tabular-nums ${r.key === "difference" && (v ?? 0) > 0 ? "text-red-700 dark:text-red-400" : ""}`}>
                        {cell(r.key, v, shifts[i].voidedCount)}
                      </td>
                    ))}
                    <td className={`px-3 py-2 text-right tabular-nums ${r.key === "difference" && r.total > 0 ? "text-red-700 dark:text-red-400" : ""}`}>
                      {cell(r.key, r.total, total.voidedCount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-zinc-500">{t("footnote")}</p>
          <div className="mt-10 hidden grid-cols-2 gap-10 text-center text-xs text-zinc-600 print:grid">
            <div className="border-t border-zinc-400 pt-1">{t("signCashier")}</div>
            <div className="border-t border-zinc-400 pt-1">{t("signReviewer")}</div>
          </div>
        </>
      )}
    </div>
  );
}
