"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

/**
 * Anything that fails in the tenant app (a page or a server action that threw)
 * lands here instead of Next's bare "Application error" page. In production
 * the original message is hidden by Next, so we show our own text.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("common.errors");
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col items-start gap-3 px-4 py-16">
      <h1 className="text-xl font-semibold text-black dark:text-white">{t("pageTitle")}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("pageBody")}</p>
      {error.digest && <p className="text-xs text-zinc-400">{t("reference", { digest: error.digest })}</p>}
      <button
        type="button"
        onClick={reset}
        className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
      >
        {t("retry")}
      </button>
    </div>
  );
}
