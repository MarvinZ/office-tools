"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import BulkImportClient from "../../_components/bulk-import-client";
import { applyProductImportAction, describeProductFileAction, previewProductImportAction } from "../actions";

const MODES = ["new", "add", "count", "update"] as const;
const DUPLICATE_ACTIONS = ["skip", "update", "add", "count", "review"];

/** The admin must pick a mode explicitly (no default) — spec §5. */
export default function ProductImportClient({
  fields,
  locations,
}: {
  fields: { key: string; required?: boolean }[];
  locations: { id: string; name: string }[];
}) {
  const t = useTranslations("barbers.productImport");
  const [mode, setMode] = useState<string>("");
  const [updateStock, setUpdateStock] = useState(false);

  return (
    <BulkImportClient
      ns="barbers.productImport"
      fields={fields}
      templateHref="/barbers/product-import/template"
      duplicateActions={DUPLICATE_ACTIONS}
      locations={locations}
      extra={{ mode, updateStock }}
      extraReady={mode !== ""}
      renderExtra={(disabled) => (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-zinc-500">{t("modeLabel")}</span>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {MODES.map((m) => (
              <label
                key={m}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 text-sm ${mode === m ? "border-black dark:border-white" : "border-zinc-200 dark:border-zinc-700"}`}
              >
                <span className="flex items-center gap-2 font-medium text-black dark:text-white">
                  <input type="radio" name="mode" value={m} checked={mode === m} disabled={disabled} onChange={() => setMode(m)} />
                  {t(`mode.${m}`)}
                </span>
                <span className="text-xs text-zinc-500">{t(`modeHint.${m}`)}</span>
              </label>
            ))}
          </div>
          {mode === "update" && (
            <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
              <input type="checkbox" checked={updateStock} disabled={disabled} onChange={(e) => setUpdateStock(e.target.checked)} />
              {t("updateStock")}
            </label>
          )}
          <p className="text-xs text-zinc-500">{t("locationHint")}</p>
        </div>
      )}
      describe={describeProductFileAction}
      preview={previewProductImportAction}
      apply={applyProductImportAction}
    />
  );
}
