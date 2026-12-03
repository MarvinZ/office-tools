import Link from "next/link";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { getStaffDeductions } from "@/services/barbers/staff-deductions";
import { can } from "@/lib/barbers/permissions";
import { fortnightKey, fortnightOf, parseFortnightKey, shiftFortnight } from "@/lib/barbers/settlement";
import { fmtDay, todayBusinessDate } from "@/lib/barbers/dates";
import { fmtColones } from "@/lib/barbers/currency";
import { fmtDateTime } from "../panel/_lib/format";
import PrintButton from "../settlements/_components/print-button";
import AppliedControl from "./_components/applied-control";

export const dynamic = "force-dynamic";

/**
 * Deductions account of staff people (cashiers…), per fortnight: vales,
 * products and services on credit, and shortfalls an admin decided to charge.
 * No commission or IVA: a report to apply to their pay outside the system.
 */
export default async function StaffDeductionsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { period } = await searchParams;
  const [{ tenant, role }, t, locale] = await Promise.all([getMyBarbersRole(), getTranslations("barbers.staff"), getLocale()]);
  const fortnight = parseFortnightKey(period) ?? fortnightOf(todayBusinessDate());
  const key = fortnightKey(fortnight);
  const accounts = await getStaffDeductions(tenant.id, fortnight);
  const canApply = can(role, "settle");
  const nav = "inline-flex items-center rounded-lg border border-zinc-200 p-2 text-zinc-500 hover:text-black dark:border-zinc-700 dark:hover:text-white print:hidden";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
        </div>
        <div className="print:hidden">
          <PrintButton />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Link href={`/barbers/staff?period=${fortnightKey(shiftFortnight(fortnight, -1))}`} className={nav} aria-label={t("prev")}>
          <ChevronLeft size={16} />
        </Link>
        <span className="text-sm font-medium text-black dark:text-white">{fmtDay(fortnight.from)} – {fmtDay(fortnight.to)}</span>
        <Link href={`/barbers/staff?period=${fortnightKey(shiftFortnight(fortnight, 1))}`} className={nav} aria-label={t("next")}>
          <ChevronRight size={16} />
        </Link>
      </div>

      {accounts.length === 0 ? (
        <p className="rounded-xl border border-zinc-200 p-6 text-center text-sm text-zinc-500 dark:border-zinc-800">{t("empty")}</p>
      ) : (
        accounts.map((a) => (
          <section key={a.barberId} className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-4 break-inside-avoid dark:border-zinc-800 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold text-black dark:text-white">{a.name}</h2>
                <p className="text-xs text-zinc-500">
                  {a.applied
                    ? t("appliedOn", { when: fmtDateTime(a.applied.appliedAt, locale), amount: fmtColones(a.applied.amount) })
                    : t("pending")}
                  {a.applied?.note ? ` · ${a.applied.note}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-lg font-semibold tabular-nums text-black dark:text-white">{fmtColones(a.total)}</span>
                {canApply && <div className="print:hidden"><AppliedControl period={key} barberId={a.barberId} applied={!!a.applied} /></div>}
              </div>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
                  <th className="py-1.5 pr-3 font-semibold">{t("date")}</th>
                  <th className="py-1.5 pr-3 font-semibold">{t("concept")}</th>
                  <th className="py-1.5 pr-3 font-semibold">{t("detail")}</th>
                  <th className="py-1.5 text-right font-semibold">{t("amount")}</th>
                </tr>
              </thead>
              <tbody>
                {a.items.map((i, n) => (
                  <tr key={n} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                    <td className="whitespace-nowrap py-1.5 pr-3 tabular-nums text-zinc-600 dark:text-zinc-400">{fmtDay(i.date)}</td>
                    <td className="py-1.5 pr-3">{t(`kinds.${i.kind}`)}</td>
                    <td className="py-1.5 pr-3 text-zinc-600 dark:text-zinc-400">{i.description || "—"}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtColones(i.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}
      <p className="text-xs text-zinc-400">{t("footnote")}</p>
    </div>
  );
}
