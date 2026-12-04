import { getLocale, getTranslations } from "next-intl/server";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { helpArticlesFor } from "@/lib/barbers/help";
import { helpPlainText } from "@/lib/barbers/help/markdown";
import HelpIndex from "./_components/help-index";

export const dynamic = "force-dynamic";

/** Barbers → Ayuda: the how-to guides this person's role can use, with search. */
export default async function HelpPage() {
  const [me, t, locale] = await Promise.all([getMyBarbersRole(), getTranslations("barbers.help"), getLocale()]);
  const articles = helpArticlesFor(me.role).map((a) => ({
    slug: a.slug,
    title: a.title,
    summary: a.summary,
    text: `${a.title}\n${a.summary}\n${helpPlainText(a.body)}`,
  }));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
        <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
        {locale !== "es" && <p className="mt-1 text-xs text-zinc-400">{t("spanishOnly")}</p>}
      </div>
      <HelpIndex articles={articles} />
    </div>
  );
}
