"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { unwrap } from "@/lib/barbers/errors";
import { countDifferences } from "@/lib/barbers/inventory";
import { applyPhysicalCountAction } from "../actions";

type Row = { productId: string; name: string; sku: string | null; category: string | null; unit: string | null; system: number };

export default function CountForm({ locationId, rows }: { locationId: string; rows: Row[] }) {
  const t = useTranslations("barbers.inventory");
  const router = useRouter();
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const parsed = (id: string) => {
    const v = counted[id]?.trim();
    return v ? Number(v) : null;
  };
  const diffs = useMemo(
    () => countDifferences(rows.map((r) => ({ productId: r.productId, system: r.system, counted: parsed(r.productId) }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, counted]
  );
  const invalid = rows.some((r) => {
    const v = parsed(r.productId);
    return v != null && (!Number.isFinite(v) || v < 0);
  });
  const typed = rows.filter((r) => parsed(r.productId) != null).length;
  const byId = new Map(rows.map((r) => [r.productId, r]));
  const q = filter.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || (r.sku ?? "").toLowerCase().includes(q)) : rows;
  const cell = "px-3 py-2";
  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";

  if (reviewing) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-black dark:text-white">{t("count.reviewTitle", { count: diffs.length })}</h2>
        {diffs.length === 0 ? (
          <p className="text-sm text-zinc-500">{t("count.noDifferences")}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                  <th className={th}>{t("product")}</th>
                  <th className={`${th} text-right`}>{t("count.system")}</th>
                  <th className={`${th} text-right`}>{t("count.counted")}</th>
                  <th className={`${th} text-right`}>{t("count.difference")}</th>
                </tr>
              </thead>
              <tbody>
                {diffs.map((d) => (
                  <tr key={d.productId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                    <td className={cell}>{byId.get(d.productId)?.name}</td>
                    <td className={`${cell} text-right tabular-nums`}>{d.system}</td>
                    <td className={`${cell} text-right tabular-nums`}>{d.counted}</td>
                    <td className={`${cell} text-right tabular-nums font-medium ${d.difference < 0 ? "text-red-700 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>
                      {d.difference > 0 ? "+" : ""}
                      {d.difference}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-zinc-500">{t("count.confirmHint")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending || diffs.length === 0}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const { adjusted } = await unwrap(
                    applyPhysicalCountAction(
                      locationId,
                      diffs.map((d) => ({ productId: d.productId, counted: d.counted }))
                    )
                  );
                  setDone(t("count.applied", { count: adjusted }));
                  setCounted({});
                  setReviewing(false);
                  router.refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                }
              })
            }
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {t("count.confirm")}
          </button>
          <button type="button" onClick={() => setReviewing(false)} className="text-sm text-zinc-600 underline dark:text-zinc-300">
            {t("count.back")}
          </button>
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t("searchProduct")}
          className="w-64 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
        />
        <span className="text-sm text-zinc-500">{t("count.progress", { typed, total: rows.length })}</span>
      </div>
      {done && <p className="text-sm text-green-700 dark:text-green-400">{done}</p>}
      <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
              <th className={th}>{t("product")}</th>
              <th className={th}>{t("sku")}</th>
              <th className={th}>{t("category")}</th>
              <th className={`${th} text-right`}>{t("count.system")}</th>
              <th className={`${th} text-right`}>{t("count.counted")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const v = parsed(r.productId);
              const differs = v != null && Math.round(v * 1000) !== Math.round(r.system * 1000);
              return (
                <tr key={r.productId} className={`border-b border-zinc-100 last:border-0 dark:border-zinc-800 ${differs ? "bg-amber-50/60 dark:bg-amber-950/20" : ""}`}>
                  <td className={`${cell} text-black dark:text-white`}>{r.name}</td>
                  <td className={`${cell} text-zinc-500`}>{r.sku ?? "—"}</td>
                  <td className={`${cell} text-zinc-500`}>{r.category ?? "—"}</td>
                  <td className={`${cell} text-right tabular-nums text-zinc-600 dark:text-zinc-300`}>
                    {r.system} {r.unit ?? ""}
                  </td>
                  <td className={`${cell} text-right`}>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      value={counted[r.productId] ?? ""}
                      onChange={(e) => setCounted((c) => ({ ...c, [r.productId]: e.target.value }))}
                      aria-label={`${t("count.counted")}: ${r.name}`}
                      className="w-24 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-right text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={typed === 0 || invalid}
          onClick={() => setReviewing(true)}
          className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {t("count.review")}
        </button>
        {invalid && <span className="text-sm text-red-600">{t("count.invalid")}</span>}
      </div>
    </div>
  );
}
