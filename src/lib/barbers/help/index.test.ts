import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP_ARTICLES, helpArticlesFor } from ".";
import { parseHelp } from "./markdown";

describe("help articles", () => {
  it("have unique slugs and orders, and someone can read each one", () => {
    expect(new Set(HELP_ARTICLES.map((a) => a.slug)).size).toBe(HELP_ARTICLES.length);
    expect(new Set(HELP_ARTICLES.map((a) => a.order)).size).toBe(HELP_ARTICLES.length);
    for (const a of HELP_ARTICLES) {
      expect(a.areas.length, a.slug).toBeGreaterThan(0);
      expect(a.title.trim() && a.summary.trim(), a.slug).toBeTruthy();
    }
  });

  it("parse into sections and only link to pages that exist", () => {
    for (const a of HELP_ARTICLES) {
      const blocks = parseHelp(a.body);
      expect(blocks.filter((b) => b.kind === "h2").length, a.slug).toBeGreaterThanOrEqual(2);
      const links = blocks.flatMap((b) => ("inlines" in b ? b.inlines : "items" in b ? b.items.flat() : [])).filter((x) => x.kind === "link");
      for (const l of links) {
        const path = l.href.split(/[?#]/)[0];
        // The page must exist (the app folder has a page.tsx for that path).
        expect(existsSync(`src/app/(app)${path}/page.tsx`), `${a.slug}: ${l.href}`).toBe(true);
      }
    }
  });

  it("filters by role", () => {
    expect(helpArticlesFor("admin").length).toBe(HELP_ARTICLES.length);
    expect(helpArticlesFor("cashier").every((a) => a.areas.includes("operate"))).toBe(true);
    expect(helpArticlesFor("accountant").every((a) => a.areas.includes("view"))).toBe(true);
  });
});
