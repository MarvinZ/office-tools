/**
 * The small markdown subset help articles are written in — enough for how-to
 * guides, nothing to install:
 *
 *   ## Heading / ### Subheading
 *   paragraphs (blank line between them; consecutive lines are joined)
 *   - bullet        1. numbered step
 *   > tip or warning callout
 *   **bold**        [text](/barbers/...)   (links only inside the app)
 *
 * Anything else is shown as plain text. Pure, so it's unit-tested.
 */

export type Inline = { kind: "text"; text: string } | { kind: "bold"; text: string } | { kind: "link"; text: string; href: string };

export type Block =
  | { kind: "h2" | "h3"; id: string; text: string }
  | { kind: "p" | "tip"; inlines: Inline[] }
  | { kind: "ul" | "ol"; items: Inline[][] };

/** "Paso a paso" → "paso-a-paso" (anchor ids for the table of contents). */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "bold", text: m[1] });
    // Only links inside the app; anything else stays as its text.
    else if (m[3].startsWith("/barbers")) out.push({ kind: "link", text: m[2], href: m[3] });
    else out.push({ kind: "text", text: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export function parseHelp(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let tip: string[] = [];
  let list: { kind: "ul" | "ol"; items: Inline[][] } | null = null;
  const ids = new Set<string>();

  const flush = () => {
    if (para.length) blocks.push({ kind: "p", inlines: parseInline(para.join(" ")) });
    if (tip.length) blocks.push({ kind: "tip", inlines: parseInline(tip.join(" ")) });
    if (list) blocks.push(list);
    para = [];
    tip = [];
    list = null;
  };
  const uniqueId = (text: string) => {
    const base = slugify(text) || "seccion";
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return id;
  };

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = line.match(/^(#{2,3})\s+(.*)$/);
    if (heading) {
      flush();
      const text = heading[2].trim();
      blocks.push({ kind: heading[1].length === 2 ? "h2" : "h3", id: uniqueId(text), text });
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    const step = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || step) {
      const kind = bullet ? "ul" : "ol";
      if (!list || list.kind !== kind) {
        flush();
        list = { kind, items: [] };
      }
      list.items.push(parseInline((bullet ?? step)![1]));
      continue;
    }
    if (line.startsWith(">")) {
      if (!tip.length) flush();
      tip.push(line.replace(/^>\s?/, ""));
      continue;
    }
    if (list || tip.length) flush();
    para.push(line);
  }
  flush();
  return blocks;
}

/** Plain text of an article, for search. */
export function helpPlainText(body: string): string {
  return body.replace(/\*\*|^#+\s|^[-*>]\s|^\d+[.)]\s/gm, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

/** Case- and accent-insensitive form for matching searches. */
export function searchKey(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
