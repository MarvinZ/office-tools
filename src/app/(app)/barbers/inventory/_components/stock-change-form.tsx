"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { unwrap } from "@/lib/barbers/errors";
import { ADJUSTMENT_REASONS, type AdjustmentReason, type StockChange } from "@/lib/barbers/inventory";
import { recordStockChangeAction } from "../actions";

const input = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
const label = "flex flex-col gap-1 text-xs text-zinc-500";

/** Purchase received, adjustment (with reason) or transfer between locations — admins. */
export default function StockChangeForm({
  products,
  locations,
  defaultLocationId,
}: {
  products: { id: string; name: string; sku: string | null }[];
  locations: { id: string; name: string }[];
  defaultLocationId: string | null;
}) {
  const t = useTranslations("barbers.inventory");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<StockChange["kind"]>("purchase");
  const [productId, setProductId] = useState("");
  const [locationId, setLocationId] = useState(defaultLocationId ?? locations[0]?.id ?? "");
  const [toLocationId, setToLocationId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [reason, setReason] = useState<AdjustmentReason>("damaged");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [search, setSearch] = useState("");

  const shown = products.filter((p) => !search.trim() || `${p.name} ${p.sku ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));

  function submit() {
    const q = Number(quantity.replace(",", "."));
    if (!productId || !locationId || !(q > 0) || (kind === "transfer" && (!toLocationId || toLocationId === locationId))) {
      setMessage({ ok: false, text: t("formIncomplete") });
      return;
    }
    setMessage(null);
    startTransition(async () => {
      try {
        await unwrap(
          recordStockChangeAction({
            kind,
            productId,
            locationId,
            toLocationId: kind === "transfer" ? toLocationId : null,
            quantity: kind === "adjustment" && direction === "out" ? -q : q,
            reason: kind === "adjustment" ? reason : null,
            note: note || null,
          })
        );
        setMessage({ ok: true, text: t("changeSaved") });
        setQuantity("");
        setNote("");
        router.refresh();
      } catch (e) {
        setMessage({ ok: false, text: e instanceof Error ? e.message : t("errorGeneric") });
      }
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-black dark:text-white">{t("changeTitle")}</h2>
        <div className="flex rounded-xl border border-zinc-200 p-0.5 dark:border-zinc-800">
          {(["purchase", "adjustment", "transfer"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-lg px-3 py-1.5 text-sm ${kind === k ? "bg-black text-white dark:bg-white dark:text-black" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
            >
              {t(`change.${k}`)}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-zinc-500">{t(`changeHint.${kind}`)}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={`${label} lg:col-span-2`}>
          {t("product")}
          <div className="flex gap-2">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchProduct")} className={`${input} w-36`} />
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className={`${input} min-w-0 flex-1`}>
              <option value="">—</option>
              {shown.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.sku ? ` (${p.sku})` : ""}
                </option>
              ))}
            </select>
          </div>
        </label>
        <label className={label}>
          {kind === "transfer" ? t("fromLocation") : t("location")}
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className={input}>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {kind === "transfer" ? (
          <label className={label}>
            {t("toLocation")}
            <select value={toLocationId} onChange={(e) => setToLocationId(e.target.value)} className={input}>
              <option value="">—</option>
              {locations
                .filter((l) => l.id !== locationId)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
          </label>
        ) : kind === "adjustment" ? (
          <label className={label}>
            {t("reason")}
            <select value={reason} onChange={(e) => setReason(e.target.value as AdjustmentReason)} className={input}>
              {ADJUSTMENT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`reasons.${r}`)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {kind === "adjustment" && (
          <label className={label}>
            {t("direction")}
            <select value={direction} onChange={(e) => setDirection(e.target.value as "out" | "in")} className={input}>
              <option value="out">{t("directionOut")}</option>
              <option value="in">{t("directionIn")}</option>
            </select>
          </label>
        )}
        <label className={label}>
          {t("quantity")}
          <input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${input} tabular-nums`} />
        </label>
        <label className={`${label} lg:col-span-2`}>
          {kind === "purchase" ? t("notePurchase") : t("note")}
          <input value={note} onChange={(e) => setNote(e.target.value)} className={input} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={submit}
          className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          {pending ? t("saving") : t("saveChange")}
        </button>
        {message && <p className={`text-sm ${message.ok ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>{message.text}</p>}
      </div>
    </section>
  );
}
