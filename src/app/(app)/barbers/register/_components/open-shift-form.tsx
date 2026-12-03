"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { fmtColones } from "@/lib/barbers/currency";
import { fmtDay } from "@/lib/barbers/dates";
import { unwrap } from "@/lib/barbers/errors";
import { openShiftAction } from "../actions";

export type PendingHandover = { businessDate: string; shiftNumber: number; cashierName: string; amount: number };

/**
 * Open the register: the cash float counted into the drawer. When the previous
 * shift handed its cash to this one, the amount it declared is shown and
 * prefilled; any difference with what's counted is recorded on the shift.
 */
export default function OpenShiftForm({
  locationId,
  nextShift,
  received,
}: {
  locationId: string;
  nextShift: number;
  received?: PendingHandover | null;
}) {
  const t = useTranslations("barbers.register");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [amount, setAmount] = useState(received ? String(received.amount) : "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = amount.trim() === "" ? 0 : Number(amount);
    if (!Number.isFinite(value) || value < 0) {
      setError(t("errorAmount"));
      return;
    }
    startTransition(async () => {
      try {
        await unwrap(openShiftAction(locationId, value));
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {received && (
        <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          {t("receivedFrom", { n: received.shiftNumber, date: fmtDay(received.businessDate), name: received.cashierName, amount: fmtColones(received.amount) })}
          {amount.trim() !== "" && Number.isFinite(Number(amount)) && Number(amount) !== received.amount && (
            <span className="mt-1 block font-medium text-amber-700 dark:text-amber-400">
              {t("receivedDifference", { amount: fmtColones(received.amount - Number(amount)) })}
            </span>
          )}
        </p>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        {t("openingCash")}
        <input
          type="number"
          min="0"
          step="1"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0"
          className="w-48 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm tabular-nums text-black outline-none focus:ring-2 focus:ring-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:focus:ring-white"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-black px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
      >
        {t("open", { n: nextShift })}
      </button>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </form>
  );
}
