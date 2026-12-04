import type { BarbersArea } from "../permissions";

/**
 * One help article (Barbers → Ayuda). Content is plain text in a small
 * markdown subset (see markdown.ts). `areas`: who sees it — anyone whose role
 * has at least one of them (lib/barbers/permissions.ts).
 */
export type HelpArticle = {
  slug: string;
  title: string;
  summary: string;
  areas: BarbersArea[];
  order: number;
  body: string;
};
