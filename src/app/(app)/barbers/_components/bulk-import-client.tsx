"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Download, Upload } from "lucide-react";
import { unwrap, type ActionResult } from "@/lib/barbers/errors";
import type { ImportPreview } from "@/lib/barbers/import-display";

type Overview = { headers: string[]; rowCount: number; sample: string[][]; mapping: Partial<Record<string, number | null>> };

export type ImportOptionsBase = {
  mapping: Partial<Record<string, number | null>>;
  decisions: Record<number, string>;
  defaultAction: string;
  locationId: string | null;
};

/**
 * The shared import flow (clients, products & inventory — NOURA Dec 2026):
 * template → file → relate columns → preview with duplicates, warnings and
 * errors → decide duplicates → confirm. Nothing is written until "Confirm".
 */
export default function BulkImportClient<Extra extends Record<string, unknown>>({
  ns,
  fields,
  templateHref,
  duplicateActions,
  locations,
  extra,
  renderExtra,
  extraReady = true,
  describe,
  preview,
  apply,
}: {
  /** Messages namespace for this import's fields (e.g. "barbers.clientImport"). */
  ns: "barbers.clientImport" | "barbers.productImport";
  fields: { key: string; required?: boolean }[];
  templateHref: string;
  duplicateActions: string[];
  locations: { id: string; name: string }[];
  extra: Extra;
  renderExtra?: (disabled: boolean) => React.ReactNode;
  extraReady?: boolean;
  describe: (fd: FormData) => Promise<ActionResult<Overview>>;
  preview: (fd: FormData) => Promise<ActionResult<ImportPreview>>;
  apply: (fd: FormData) => Promise<ActionResult<{ id: string; counts: Record<string, number> }>>;
}) {
  const t = useTranslations("barbers.bulkImport");
  const tf = useTranslations(ns);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<string, number | null>>>({});
  const [defaultAction, setDefaultAction] = useState(duplicateActions[0]);
  const [locationId, setLocationId] = useState<string>("");
  const [decisions, setDecisions] = useState<Record<number, string>>({});
  const [planned, setPlanned] = useState<{ key: string; plan: ImportPreview } | null>(null);
  // A preview only stands for the options it was made with (e.g. the product import mode).
  const extraKey = JSON.stringify(extra);
  const plan = planned?.key === extraKey ? planned.plan : null;
  const setPlan = (p: ImportPreview | null) => setPlanned(p ? { key: extraKey, plan: p } : null);
  const [filter, setFilter] = useState<"all" | "problems" | "duplicates">("all");
  const [done, setDone] = useState<{ id: string; counts: Record<string, number> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const form = (opts?: Partial<ImportOptionsBase>) => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    fd.set(
      "options",
      JSON.stringify({ mapping, decisions, defaultAction, locationId: locationId || null, ...extra, ...opts })
    );
    return fd;
  };

  function run<T>(fn: () => Promise<T>, then: (v: T) => void) {
    setError(null);
    startTransition(async () => {
      try {
        then(await fn());
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
      }
    });
  }

  function choose(f: File | null) {
    setFile(f);
    setOverview(null);
    setPlan(null);
    setDone(null);
    setDecisions({});
    if (!f) return;
    const fd = new FormData();
    fd.set("file", f);
    run(() => unwrap(describe(fd)), (o) => {
      setOverview(o);
      setMapping(o.mapping);
    });
  }

  function refresh(next?: Partial<ImportOptionsBase>) {
    run(() => unwrap(preview(form(next))), setPlan);
  }

  function confirmImport() {
    if (!plan || !window.confirm(t("confirmApply", { create: plan.counts.create ?? 0, update: (plan.counts.update ?? 0) + (plan.counts.merge ?? 0) + (plan.counts.add ?? 0) + (plan.counts.count ?? 0) }))) return;
    run(() => unwrap(apply(form())), (r) => {
      setDone(r);
      setPlan(null);
      setOverview(null);
      setFile(null);
      router.refresh();
    });
  }

  const missingRequired = fields.filter((f) => f.required && mapping[f.key] == null);
  const rows = plan?.rows.filter((r) =>
    filter === "problems" ? r.issues.length > 0 || r.action === "error" || r.action === "review" : filter === "duplicates" ? r.match != null : true
  );
  const writes = plan ? (plan.counts.create ?? 0) + (plan.counts.update ?? 0) + (plan.counts.merge ?? 0) + (plan.counts.add ?? 0) + (plan.counts.count ?? 0) : 0;
  const select = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  const badge: Record<string, string> = {
    create: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
    update: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
    merge: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
    add: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
    count: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
    skip: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
    review: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    error: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  };
  const fieldLabel = (k?: string) => (k ? tf(`field.${k}`) : "");

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
        <span className="text-sm font-semibold text-black dark:text-white">{t("step1")}</span>
        <p className="text-sm text-zinc-500">{t("step1Hint")}</p>
        <a href={templateHref} className="inline-flex w-fit items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
          <Download size={16} /> {t("downloadTemplate")}
        </a>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
        <span className="text-sm font-semibold text-black dark:text-white">{t("step2")}</span>
        {renderExtra?.(pending)}
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            {t("location")}
            <select value={locationId} onChange={(e) => { setLocationId(e.target.value); setPlan(null); }} className={select}>
              <option value="">{t("noLocation")}</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-black px-4 py-2 text-sm font-medium text-white dark:bg-white dark:text-black">
            <Upload size={16} /> {file ? file.name : t("chooseFile")}
            <input type="file" accept=".xlsx,.csv" className="hidden" disabled={pending} onChange={(e) => choose(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        <p className="text-xs text-zinc-500">{t("neverAutomatic")}</p>
      </section>

      {overview && (
        <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
          <span className="text-sm font-semibold text-black dark:text-white">{t("step3", { count: overview.rowCount })}</span>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => {
              const col = mapping[f.key];
              return (
                <label key={f.key} className="flex flex-col gap-1 text-xs text-zinc-500">
                  <span>
                    {fieldLabel(f.key)}
                    {f.required && <span className="text-red-600"> *</span>}
                  </span>
                  <select
                    value={col == null ? "" : String(col)}
                    onChange={(e) => {
                      setPlan(null);
                      setMapping((m) => ({ ...m, [f.key]: e.target.value === "" ? null : Number(e.target.value) }));
                    }}
                    className={select}
                  >
                    <option value="">{t("notInFile")}</option>
                    {overview.headers.map((h, i) => (
                      <option key={i} value={i}>{h || t("columnN", { n: i + 1 })}</option>
                    ))}
                  </select>
                  {col != null && overview.sample[0] && <span className="truncate text-[11px] text-zinc-400">{t("example", { value: overview.sample[0][col] || "—" })}</span>}
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              {t("duplicatesDefault")}
              <select value={defaultAction} onChange={(e) => { setDefaultAction(e.target.value); setPlan(null); }} className={select}>
                {duplicateActions.map((a) => (
                  <option key={a} value={a}>{t(`decision.${a}`)}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={pending || missingRequired.length > 0 || !extraReady}
              onClick={() => refresh()}
              className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {pending ? t("working") : t("previewButton")}
            </button>
          </div>
          {missingRequired.length > 0 && <p className="text-xs text-red-600">{t("mapRequired", { fields: missingRequired.map((f) => fieldLabel(f.key)).join(", ") })}</p>}
          {!extraReady && <p className="text-xs text-amber-700">{t("chooseModeFirst")}</p>}
        </section>
      )}

      {plan && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(plan.counts)
              .filter(([, n]) => n > 0)
              .map(([k, n]) => (
                <span key={k} className={`rounded-full px-2.5 py-1 font-medium ${badge[k] ?? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800"}`}>
                  {t(`count.${k}`, { count: n })}
                </span>
              ))}
          </div>
          <div className="flex gap-2 text-xs">
            {(["all", "problems", "duplicates"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 ${filter === f ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-200 dark:border-zinc-700"}`}>
                {t(`filter.${f}`)}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                  <th className={th}>{t("row")}</th>
                  <th className={th}>{t("name")}</th>
                  <th className={th}>{t("result")}</th>
                  <th className={th}>{t("detail")}</th>
                </tr>
              </thead>
              <tbody>
                {rows!.map((r) => (
                  <tr key={r.row} className="border-b border-zinc-100 align-top last:border-0 dark:border-zinc-800">
                    <td className="px-3 py-2 tabular-nums text-zinc-500">{r.row}</td>
                    <td className="px-3 py-2 text-black dark:text-white">{r.name || "—"}</td>
                    <td className="px-3 py-2">
                      {r.decidable ? (
                        <select
                          value={decisions[r.row] ?? defaultAction}
                          disabled={pending}
                          onChange={(e) => {
                            const next = { ...decisions, [r.row]: e.target.value };
                            setDecisions(next);
                            refresh({ decisions: next });
                          }}
                          className={select}
                        >
                          {duplicateActions.map((a) => (
                            <option key={a} value={a}>{t(`decision.${a}`)}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge[r.action] ?? ""}`}>{t(`action.${r.action}`)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-600 dark:text-zinc-300">
                      {r.match && <p>{t("matches", { name: r.match.name, by: r.match.by.map((b) => t(`matchBy.${b}`)).join(", ") })}</p>}
                      {r.issues.map((i, n) => (
                        <p key={n} className={i.severity === "error" ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400"}>
                          {i.field ? `${fieldLabel(i.field)}: ` : ""}
                          {t(`issue.${i.code}`, i.values ?? {})}
                        </p>
                      ))}
                      {r.changes.map((c) => (
                        <p key={c.field}>
                          {fieldLabel(c.field)}: <span className="text-zinc-400 line-through">{c.from}</span> → {c.to}
                        </p>
                      ))}
                      {r.stock && <p>{t("stockChange", { before: r.stock.before, after: r.stock.after })}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
            <span>{t("summary", { writes, skipped: (plan.counts.skip ?? 0) + (plan.counts.review ?? 0), errors: plan.counts.error ?? 0 })}</span>
            <button
              type="button"
              disabled={pending || writes === 0}
              onClick={confirmImport}
              className="rounded-lg bg-black px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {t("confirm")}
            </button>
          </div>
        </section>
      )}

      {done && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300">
          <CheckCircle2 size={16} /> {t("done")}
        </p>
      )}
      {error && (
        <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
          <AlertTriangle size={16} /> {error}
        </p>
      )}
    </div>
  );
}
