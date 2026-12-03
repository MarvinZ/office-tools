"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { unwrap } from "@/lib/barbers/errors";
import type { ShortfallDecision as Decision } from "@/services/barbers/cash-shortfalls";
import { decideShortfallAction } from "../actions";

const STYLE: Record<Decision, string> = {
  charge: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  no_charge: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

/**
 * A shortfall's decision (never automatic): charge it to the cashier, don't,
 * or leave it pending. Every decision asks for a note.
 */
export default function ShortfallDecision({
  rowKey,
  decision,
  note,
  canDecide,
}: {
  rowKey: string;
  decision: Decision;
  note: string | null;
  canDecide: boolean;
}) {
  const t = useTranslations("barbers.cash");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function decide(next: Decision) {
    if (next === decision) return;
    const text = window.prompt(t("decisionNotePrompt"))?.trim();
    if (!text) return;
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(decideShortfallAction(rowKey, next, text));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  return (
    <div className="flex flex-col gap-1">
      {canDecide ? (
        <select
          aria-label={t("decision")}
          value={decision}
          disabled={pending}
          onChange={(e) => decide(e.target.value as Decision)}
          className={`rounded-md px-2 py-1 text-xs font-medium ${STYLE[decision]}`}
        >
          {(["pending", "charge", "no_charge"] as const).map((d) => (
            <option key={d} value={d}>{t(`decisions.${d}`)}</option>
          ))}
        </select>
      ) : (
        <span className={`w-fit rounded-md px-2 py-1 text-xs font-medium ${STYLE[decision]}`}>{t(`decisions.${decision}`)}</span>
      )}
      {note && <span className="text-xs text-zinc-500">{note}</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
