"use client";
/* eslint-disable @next/next/no-img-element -- logos of any size from Blob; object-contain keeps the aspect ratio. */

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { unwrap } from "@/lib/barbers/errors";
import { contrastRatio, normalizeHex, NOURA_COLORS, readableOn, type Branding } from "@/lib/branding";
import { removeLogoAction, saveBrandingAction, uploadLogoAction } from "../actions";

const inputCls =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-black outline-none focus:border-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:focus:border-white";

export default function BrandingForm({ initial, tenantName }: { initial: Branding; tenantName: string }) {
  const t = useTranslations("barbers.branding");
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState(initial.displayName ?? "");
  const [primary, setPrimary] = useState(initial.primaryColor ?? "");
  const [secondary, setSecondary] = useState(initial.secondaryColor ?? "");

  function run(fn: () => Promise<void>) {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      try {
        await fn();
        setSaved(true);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  const p = normalizeHex(primary);
  const s = normalizeHex(secondary);
  const onP = p ? readableOn(p) : null;
  const shownName = name.trim() || tenantName;

  const colorField = (label: string, hint: string, value: string, set: (v: string) => void) => {
    const hex = normalizeHex(value);
    return (
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-black dark:text-white">{label}</span>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={hex ?? "#000000"}
            onChange={(e) => set(e.target.value.toUpperCase())}
            className="h-9 w-12 cursor-pointer rounded border border-zinc-300 dark:border-zinc-700"
            aria-label={label}
          />
          <input value={value} onChange={(e) => set(e.target.value)} placeholder="#7B8F84" className={`${inputCls} font-mono`} />
        </div>
        {value.trim() && !hex ? <span className="text-xs text-red-600">{t("hexFormat")}</span> : <span className="text-xs text-zinc-500">{hint}</span>}
      </label>
    );
  };

  return (
    <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-5 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-black dark:text-white">{t("displayName")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={tenantName} className={inputCls} />
          <span className="text-xs text-zinc-500">{t("displayNameHint")}</span>
        </label>

        <div className="flex flex-col gap-2 text-sm">
          <span className="font-medium text-black dark:text-white">{t("logo")}</span>
          <div className="flex items-center gap-3">
            <div className="flex h-16 w-32 items-center justify-center rounded-md border border-dashed border-zinc-300 bg-white p-1 dark:border-zinc-700">
              {initial.logoUrl ? <img src={initial.logoUrl} alt={shownName} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-zinc-400">{t("noLogo")}</span>}
            </div>
            <div className="flex h-16 w-32 items-center justify-center rounded-md bg-zinc-900 p-1">
              {initial.logoUrl && <img src={initial.logoUrl} alt="" className="max-h-full max-w-full object-contain" />}
            </div>
          </div>
          <div className="flex gap-3">
            <button type="button" disabled={pending} onClick={() => fileRef.current?.click()} className="text-sm font-medium text-black underline disabled:opacity-50 dark:text-white">
              {initial.logoUrl ? t("replaceLogo") : t("uploadLogo")}
            </button>
            {initial.logoUrl && (
              <button type="button" disabled={pending} onClick={() => run(() => unwrap(removeLogoAction()))} className="text-sm text-zinc-500 hover:text-red-600 disabled:opacity-50">
                {t("removeLogo")}
              </button>
            )}
          </div>
          <span className="text-xs text-zinc-500">{t("logoHint")}</span>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const fd = new FormData();
              fd.set("file", file);
              run(() => unwrap(uploadLogoAction(fd)));
            }}
          />
        </div>

        {colorField(t("primary"), t("primaryHint"), primary, setPrimary)}
        {colorField(t("secondary"), t("secondaryHint"), secondary, setSecondary)}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending || (!!primary.trim() && !p) || (!!secondary.trim() && !s)}
            onClick={() => run(() => unwrap(saveBrandingAction({ displayName: name, primaryColor: primary, secondaryColor: secondary })))}
            className="rounded-md bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {t("save")}
          </button>
          <button type="button" disabled={pending} onClick={() => { setPrimary(NOURA_COLORS.primary); setSecondary(NOURA_COLORS.secondary); }} className="text-sm text-zinc-600 underline dark:text-zinc-300">
            {t("useNoura")}
          </button>
          <button type="button" disabled={pending} onClick={() => { setPrimary(""); setSecondary(""); }} className="text-sm text-zinc-500 underline">
            {t("resetColors")}
          </button>
          {saved && !error && <span className="text-sm text-green-700 dark:text-green-400">{t("saved")}</span>}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      </div>

      {/* Preview: header, tab and a button, as the app will show them. */}
      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium text-black dark:text-white">{t("preview")}</span>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800">
          <div className="h-1" style={{ background: p ?? "transparent" }} />
          <div className="flex h-12 items-center gap-3 border-b border-zinc-200 px-4">
            {initial.logoUrl && <img src={initial.logoUrl} alt="" className="h-7 max-w-24 object-contain" />}
            <span className="text-sm font-semibold text-black">{shownName}</span>
          </div>
          <div className="flex gap-1 border-b border-zinc-200 px-4">
            <span className="border-b-2 px-3 py-2 text-sm font-medium text-black" style={{ borderColor: p ?? "#000" }}>{t("previewTab")}</span>
            <span className="px-3 py-2 text-sm text-zinc-500">{t("previewTab2")}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 p-4">
            <span className="rounded-md px-4 py-2 text-sm font-medium" style={{ background: p ?? "#000", color: onP ?? "#fff" }}>{t("previewButton")}</span>
            {s && <span className="rounded-full px-3 py-1 text-xs" style={{ background: s, color: readableOn(s) }}>{t("previewBadge")}</span>}
          </div>
        </div>
        {p && onP && (
          <p className="text-xs text-zinc-500">
            {t("contrastNote", { color: onP === "#000000" ? t("black") : t("white"), ratio: contrastRatio(p, onP).toFixed(1) })}
          </p>
        )}
        <p className="text-xs text-zinc-500">{t("scopeNote")}</p>
      </div>
    </div>
  );
}
