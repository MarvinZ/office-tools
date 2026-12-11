import { getTranslations } from "next-intl/server";
import { requireBarbersPage } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { getSalesReport } from "@/services/barbers/sales-report";
import { listLocations } from "@/services/barbers/locations";
import { fmtColones } from "@/lib/barbers/currency";
import { fmtDay } from "@/lib/barbers/dates";
import PrintButton from "../settlements/_components/print-button";
import { parseSalesParams } from "./params";

export const dynamic = "force-dynamic";

function Table({ title, head, rows, empty }: { title: string; head: string[]; rows: (string | number)[][]; empty: string }) {
  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  return (
    <section className="flex flex-col gap-2 break-inside-avoid">
      <h2 className="text-base font-semibold text-black dark:text-white print:text-black">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 print:border-zinc-300">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 print:bg-white">
                {head.map((h, i) => (
                  <th key={i} className={i === 0 ? th : `${th} text-right`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                  {row.map((c, j) => (
                    <td key={j} className={j === 0 ? "px-3 py-2" : "px-3 py-2 text-right tabular-nums"}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Sales for any date range (master spec §16): per day, method, professional, service, product; discounts and vales. */
export default async function SalesReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/sales-report"]);
  const [params, t] = await Promise.all([searchParams, getTranslations("barbers.salesReport")]);
  const locations = (await listLocations(me.tenant.id)).filter((l) => l.status === "active");
  const f = parseSalesParams(params, locations.map((l) => l.id));
  const r = await getSalesReport(me.tenant.id, f);
  const query = new URLSearchParams(Object.entries({ from: f.from, to: f.to, location: f.locationId ?? "" }).filter(([, v]) => v)).toString();
  const field = "rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
  const card = "rounded-xl border border-zinc-200 p-4 dark:border-zinc-800 print:border-zinc-300";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10 print:p-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white print:text-black">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {fmtDay(f.from)} – {fmtDay(f.to)} · {f.locationId ? locations.find((l) => l.id === f.locationId)?.name : t("allLocations")}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <a href={`/barbers/sales-report/export?${query}`} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">{t("excel")}</a>
          <PrintButton />
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3 print:hidden">
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          {t("from")}
          <input type="date" name="from" defaultValue={f.from} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          {t("to")}
          <input type="date" name="to" defaultValue={f.to} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          {t("location")}
          <select name="location" defaultValue={f.locationId ?? ""} className={field}>
            <option value="">{t("allLocations")}</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </label>
        <button className="rounded-lg bg-black px-4 py-1.5 text-sm font-medium text-white dark:bg-white dark:text-black">{t("apply")}</button>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          [t("total"), fmtColones(r.totals.total)],
          [t("services"), `${fmtColones(r.totals.services)} · ${r.totals.serviceCount}`],
          [t("products"), `${fmtColones(r.totals.products)} · ${r.totals.productUnits} u.`],
          [t("discounts"), fmtColones(r.totals.discounts)],
          [t("vales"), fmtColones(r.totals.vales)],
        ].map(([label, value]) => (
          <div key={label} className={card}>
            <p className="text-xs uppercase tracking-wide text-zinc-500">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-black dark:text-white print:text-black">{value}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-zinc-500">{t("rule")}</p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Table empty={t("empty")} title={t("byMethod")} head={[t("method"), t("amount")]} rows={r.byMethod.map((m) => [m.paymentMethodId ? (r.methodNames[m.paymentMethodId] ?? "—") : "—", fmtColones(m.amount)])} />
        <Table empty={t("empty")} title={t("byProfessional")} head={[t("professional"), t("count"), t("amount"), t("discounts")]} rows={r.byProfessional.map((p) => [p.name, p.count, fmtColones(p.amount), p.discounts ? fmtColones(p.discounts) : "—"])} />
        <Table empty={t("empty")} title={t("byService")} head={[t("service"), t("count"), t("amount")]} rows={r.byService.map((s) => [s.name, s.count, fmtColones(s.amount)])} />
        <Table empty={t("empty")} title={t("byProduct")} head={[t("product"), t("units"), t("amount")]} rows={r.byProduct.map((p) => [p.name, p.units, fmtColones(p.amount)])} />
        <Table empty={t("empty")} title={t("valesByPerson")} head={[t("person"), t("count"), t("amount")]} rows={r.vales.map((v) => [v.name, v.count, fmtColones(v.amount)])} />
        <Table empty={t("empty")} title={t("byDay")} head={[t("date"), t("services"), t("products"), t("total")]} rows={r.byDay.map((d) => [fmtDay(d.date), fmtColones(d.services), fmtColones(d.products), fmtColones(d.total)])} />
      </div>
    </div>
  );
}
