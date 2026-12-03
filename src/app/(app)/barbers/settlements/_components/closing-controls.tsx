"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BadgeCheck, Lock, LockOpen, Mail } from "lucide-react";
import { approveFortnightAction, closeFortnightAction, reopenFortnightAction, sendReceiptsAction } from "../actions";
import { unwrap } from "@/lib/barbers/errors";

/**
 * Close (freeze) or reopen the fortnight. Rendered only for admins. When a
 * closing check fails, closing needs a documented exception (Brayan, Dec 2026).
 */
export default function ClosingControls({
  period,
  closed,
  checksOk,
  approved,
}: {
  period: string;
  closed: boolean;
  checksOk: boolean;
  approved: boolean;
}) {
  const t = useTranslations("barbers.settlements");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run() {
    // Reopening needs a reason (spec §11.1); closing just a confirmation.
    let reason = "";
    if (closed) {
      reason = window.prompt(t("reopenReasonPrompt"))?.trim() ?? "";
      if (!reason) return;
    } else if (!checksOk) {
      reason = window.prompt(t("exceptionReasonPrompt"))?.trim() ?? "";
      if (!reason) return;
    } else if (!window.confirm(t("confirmClose"))) {
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await (closed ? unwrap(reopenFortnightAction(period, reason)) : unwrap(closeFortnightAction(period, reason || undefined)));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorClosing"));
      }
    });
  }

  const [note, setNote] = useState<string | null>(null);

  function approve() {
    if (!window.confirm(t("confirmApprove"))) return;
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(approveFortnightAction(period));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorClosing"));
      }
    });
  }

  function send() {
    if (!window.confirm(t("confirmSendReceipts"))) return;
    setError(null);
    startTransition(async () => {
      try {
        const r = await unwrap(sendReceiptsAction(period));
        setNote(t("receiptsSent", r));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorClosing"));
      }
    });
  }

  const secondary =
    "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-600 hover:text-black disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-white";

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
      {closed && !approved && (
        <button onClick={approve} disabled={pending} className={secondary}>
          <BadgeCheck size={14} />
          {t("approve")}
        </button>
      )}
      {closed && approved && (
        <button onClick={send} disabled={pending} className={secondary}>
          <Mail size={14} />
          {t("sendReceipts")}
        </button>
      )}
      <button
        onClick={run}
        disabled={pending}
        className={
          closed
            ? "inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-600 hover:text-black disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-white"
            : "inline-flex items-center gap-1.5 rounded-lg bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        }
      >
        {closed ? <LockOpen size={14} /> : <Lock size={14} />}
        {pending ? t("working") : t(closed ? "reopen" : checksOk ? "close" : "closeWithException")}
      </button>
      </div>
      {note && <p className="text-xs text-green-700 dark:text-green-400">{note}</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
