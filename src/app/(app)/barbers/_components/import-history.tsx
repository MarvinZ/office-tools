"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { FileWarning, Undo2 } from "lucide-react";
import { unwrap, type ActionResult } from "@/lib/barbers/errors";

export type ImportHistoryItem = {
  id: string;
  fileName: string;
  mode: string | null;
  locationName: string | null;
  status: string;
  counts: Record<string, number>;
  createdByName: string;
  createdAt: Date;
  revertedAt: Date | null;
  revertReason: string | null;
};

/** Past imports (clients or products): who, when, file, results, errors file and revert. */
export default function ImportHistory({
  items,
  errorsHref,
  modeLabels,
  revert,
}: {
  items: ImportHistoryItem[];
  /** Base path; the errors file is at `${errorsHref}/${id}/errors`. */
  errorsHref: string;
  modeLabels?: Record<string, string>;
  revert: (id: string, reason: string) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("barbers.bulkImport");
  const format = useFormatter();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onRevert(id: string) {
    const reason = window.prompt(t("revertReason"));
    if (reason == null) return;
    if (!reason.trim()) {
      setError(t("revertReasonRequired"));
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(revert(id, reason));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
      }
    });
  }

  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-black dark:text-white">{t("history")}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("noHistory")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                <th className={th}>{t("when")}</th>
                <th className={th}>{t("who")}</th>
                <th className={th}>{t("file")}</th>
                <th className={th}>{t("results")}</th>
                <th className={th}>{t("status")}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const failed = (i.counts.error ?? 0) + (i.counts.review ?? 0);
                return (
                  <tr key={i.id} className="border-b border-zinc-100 align-top last:border-0 dark:border-zinc-800">
                    <td className="whitespace-nowrap px-3 py-2 text-zinc-600 dark:text-zinc-300">
                      {format.dateTime(new Date(i.createdAt), { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{i.createdByName}</td>
                    <td className="px-3 py-2">
                      <p className="text-black dark:text-white">{i.fileName}</p>
                      <p className="text-xs text-zinc-500">
                        {[i.mode ? (modeLabels?.[i.mode] ?? null) : null, i.locationName].filter(Boolean).join(" · ")}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-600 dark:text-zinc-300">
                      {Object.entries(i.counts)
                        .filter(([k, n]) => n > 0 && k !== "warnings")
                        .map(([k, n]) => t(`count.${k}`, { count: n }))
                        .join(" · ")}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {i.status === "reverted" ? (
                        <>
                          <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{t("reverted")}</span>
                          {i.revertReason && <p className="mt-1 text-zinc-500">{i.revertReason}</p>}
                        </>
                      ) : (
                        <span className="rounded-full bg-green-100 px-2 py-0.5 font-medium text-green-700 dark:bg-green-900/40 dark:text-green-300">{t("imported")}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <div className="flex justify-end gap-2">
                        {failed > 0 && (
                          <a href={`${errorsHref}/${i.id}/errors`} className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-xs hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
                            <FileWarning size={14} /> {t("errorsFile")}
                          </a>
                        )}
                        {i.status !== "reverted" && (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => onRevert(i.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-xs hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
                          >
                            <Undo2 size={14} /> {t("revert")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}
