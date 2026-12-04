"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { unwrap } from "@/lib/barbers/errors";
import { setMinStockAction } from "../actions";

/** Inline edit of a product's minimum at one location (admins). */
export default function MinStockCell({ productId, locationId, value }: { productId: string; locationId: string; value: number | null }) {
  const t = useTranslations("barbers.inventory");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(value == null ? "" : String(value));
  const [error, setError] = useState(false);

  function save() {
    const trimmed = text.trim();
    const next = trimmed === "" ? null : Number(trimmed.replace(",", "."));
    if (next === value || (next != null && !(next >= 0))) {
      setText(value == null ? "" : String(value));
      return;
    }
    startTransition(async () => {
      try {
        await unwrap(setMinStockAction(productId, locationId, next));
        setError(false);
        router.refresh();
      } catch {
        setError(true);
      }
    });
  }

  return (
    <input
      aria-label={t("minStock")}
      inputMode="decimal"
      value={text}
      disabled={pending}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      placeholder="—"
      className={`w-16 rounded border bg-transparent px-1 py-0.5 text-right tabular-nums ${error ? "border-red-400" : "border-transparent hover:border-zinc-300 focus:border-zinc-400 dark:hover:border-zinc-600"}`}
    />
  );
}
