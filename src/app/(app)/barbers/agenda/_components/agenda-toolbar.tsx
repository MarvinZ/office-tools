"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Day / week / month, previous / today / next, a date, one collaborator, and whether to show cancelled ones. */
export default function AgendaToolbar({
  view,
  date,
  today,
  links,
  showCancelled,
  people,
  barber,
  baseHref,
}: {
  view: "day" | "week" | "month";
  date: string;
  today: string;
  links: Record<"prev" | "next" | "today" | "day" | "week" | "month" | "cancelled", string>;
  showCancelled: boolean;
  people: { id: string; name: string }[];
  barber: string | null;
  /** Current URL without date and barber. */
  baseHref: string;
}) {
  const t = useTranslations("barbers.agenda");
  const router = useRouter();
  const go = (over: { date?: string; barber?: string | null }) => {
    const q = new URLSearchParams(baseHref.split("?")[1] ?? "");
    q.set("date", over.date ?? date);
    const b = over.barber === undefined ? barber : over.barber;
    if (b) q.set("barber", b);
    router.push(`/barbers/agenda?${q}`);
  };
  const pill = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm ${active ? "bg-black text-white dark:bg-white dark:text-black" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`;
  const select = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-xl border border-zinc-200 p-0.5 dark:border-zinc-800">
        {(["day", "week", "month"] as const).map((v) => (
          <Link key={v} href={links[v]} className={pill(view === v)}>
            {t(`view.${v}`)}
          </Link>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <Link href={links.prev} aria-label={t("previous")} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800">
          <ChevronLeft size={18} />
        </Link>
        <Link href={links.today} className={pill(false) + (date === today ? " font-semibold" : "")}>
          {t("today")}
        </Link>
        <Link href={links.next} aria-label={t("next")} className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800">
          <ChevronRight size={18} />
        </Link>
      </div>
      <input type="date" value={date} onChange={(e) => e.target.value && go({ date: e.target.value })} className={select} aria-label={t("date")} />
      <select value={barber ?? ""} onChange={(e) => go({ barber: e.target.value || null })} className={select} aria-label={t("collaborator")}>
        <option value="">{t("everyone")}</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <Link href={links.cancelled} className="flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-300">
        <input type="checkbox" readOnly checked={showCancelled} className="pointer-events-none" />
        {t("showCancelled")}
      </Link>
    </div>
  );
}
