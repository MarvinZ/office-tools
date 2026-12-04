"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { searchKey } from "@/lib/barbers/help/markdown";

type Item = { slug: string; title: string; summary: string; text: string };

/** List of guides; the search matches every word anywhere in a guide (accents ignored). */
export default function HelpIndex({ articles }: { articles: Item[] }) {
  const t = useTranslations("barbers.help");
  const [query, setQuery] = useState("");
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  const shown = words.length ? articles.filter((a) => words.every((w) => searchKey(a.text).includes(w))) : articles;

  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900">
        <Search size={16} className="text-zinc-400" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("search")}
          aria-label={t("search")}
          className="w-full bg-transparent text-sm text-black outline-none dark:text-white"
        />
      </label>
      {shown.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("noResults")}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map((a) => (
            <li key={a.slug}>
              <Link
                href={`/barbers/help/${a.slug}`}
                className="flex h-full flex-col gap-1 rounded-2xl border border-zinc-200 p-4 hover:border-zinc-400 dark:border-zinc-800 dark:hover:border-zinc-600"
              >
                <span className="font-medium text-black dark:text-white">{a.title}</span>
                <span className="text-sm text-zinc-500">{a.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
