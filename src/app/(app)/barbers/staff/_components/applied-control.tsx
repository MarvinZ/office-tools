"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { unwrap } from "@/lib/barbers/errors";
import { setStaffDeductionsAppliedAction } from "../actions";

/** Mark a person's fortnight of deductions as applied to their pay, or undo it. */
export default function AppliedControl({ period, barberId, applied }: { period: string; barberId: string; applied: boolean }) {
  const t = useTranslations("barbers.staff");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run() {
    let note: string | undefined;
    if (!applied) {
      const text = window.prompt(t("applyNotePrompt"));
      if (text === null) return;
      note = text;
    } else if (!window.confirm(t("undoConfirm"))) {
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(setStaffDeductionsAppliedAction(period, barberId, !applied, note));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={run}
        className={
          applied
            ? "rounded-lg px-3 py-1.5 text-xs text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800"
            : "rounded-lg bg-black px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black"
        }
      >
        {t(applied ? "undo" : "markApplied")}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
