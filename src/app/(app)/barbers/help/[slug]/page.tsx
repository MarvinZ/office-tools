import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { helpArticle, helpArticlesFor } from "@/lib/barbers/help";
import { parseHelp, type Block, type Inline } from "@/lib/barbers/help/markdown";

export const dynamic = "force-dynamic";

/** One guide. Articles a role can't use don't exist for it (404). */
export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const [{ slug }, me, t] = await Promise.all([params, getMyBarbersRole(), getTranslations("barbers.help")]);
  const article = helpArticle(me.role, slug);
  if (!article) notFound();

  const blocks = parseHelp(article.body);
  const sections = blocks.filter((b): b is Extract<Block, { kind: "h2" | "h3" }> => b.kind === "h2");
  const list = helpArticlesFor(me.role);
  const i = list.findIndex((a) => a.slug === slug);
  const next = list[i + 1] ?? null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <Link href="/barbers/help" className="flex items-center gap-1 text-sm text-zinc-500 hover:text-black dark:hover:text-white print:hidden">
        <ArrowLeft size={14} aria-hidden />
        {t("back")}
      </Link>
      <header>
        <h1 className="text-2xl font-semibold text-black dark:text-white">{article.title}</h1>
        <p className="mt-1 text-zinc-500">{article.summary}</p>
      </header>

      {sections.length > 2 && (
        <nav aria-label={t("contents")} className="rounded-xl border border-zinc-200 p-4 text-sm dark:border-zinc-800 print:hidden">
          <p className="mb-2 font-medium text-black dark:text-white">{t("contents")}</p>
          <ul className="flex flex-col gap-1">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-zinc-600 hover:underline dark:text-zinc-300">
                  {s.text}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <article className="flex flex-col gap-4 text-[15px] leading-relaxed text-zinc-800 dark:text-zinc-200">
        {blocks.map((b, n) => {
          switch (b.kind) {
            case "h2":
              return (
                <h2 key={n} id={b.id} className="mt-4 scroll-mt-20 text-lg font-semibold text-black dark:text-white">
                  {b.text}
                </h2>
              );
            case "h3":
              return (
                <h3 key={n} id={b.id} className="mt-2 scroll-mt-20 font-semibold text-black dark:text-white">
                  {b.text}
                </h3>
              );
            case "p":
              return (
                <p key={n}>
                  <Inlines items={b.inlines} />
                </p>
              );
            case "tip":
              return (
                <p key={n} className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <Inlines items={b.inlines} />
                </p>
              );
            case "ul":
            case "ol": {
              const List = b.kind;
              return (
                <List key={n} className={`flex flex-col gap-1.5 pl-6 ${b.kind === "ol" ? "list-decimal" : "list-disc"}`}>
                  {b.items.map((item, k) => (
                    <li key={k}>
                      <Inlines items={item} />
                    </li>
                  ))}
                </List>
              );
            }
          }
        })}
      </article>

      {next && (
        <Link href={`/barbers/help/${next.slug}`} className="self-end text-sm text-zinc-500 hover:text-black dark:hover:text-white print:hidden">
          {t("next", { title: next.title })} →
        </Link>
      )}
    </div>
  );
}

function Inlines({ items }: { items: Inline[] }) {
  return (
    <>
      {items.map((x, k) =>
        x.kind === "bold" ? (
          <strong key={k} className="font-semibold text-black dark:text-white">
            {x.text}
          </strong>
        ) : x.kind === "link" ? (
          <Link key={k} href={x.href} className="underline underline-offset-2">
            {x.text}
          </Link>
        ) : (
          <span key={k}>{x.text}</span>
        )
      )}
    </>
  );
}
