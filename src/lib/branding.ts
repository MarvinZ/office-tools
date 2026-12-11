/**
 * Company look ("Identidad visual", NOURA Dec 2026). Pure helpers: colour
 * validation and a readable text colour on top of a brand colour (WCAG 2
 * contrast), so a light corporate colour never ends up with unreadable text.
 */

export type Branding = {
  displayName: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
};

export const EMPTY_BRANDING: Branding = { displayName: null, logoUrl: null, primaryColor: null, secondaryColor: null };

/** NOURA's colours as given by its administration (white, sage, black, taupe). */
export const NOURA_COLORS = { primary: "#7B8F84", secondary: "#8F887B" } as const;

const HEX = /^#[0-9a-f]{6}$/i;

/** "#7b8f84" / "7B8F84" → "#7B8F84"; null when it isn't a 6-digit hex colour. */
export function normalizeHex(value: string | null | undefined): string | null {
  if (value == null) return null;
  const v = value.trim();
  const withHash = v.startsWith("#") ? v : `#${v}`;
  return HEX.test(withHash) ? withHash.toUpperCase() : null;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #RRGGBB colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on `bg`. */
export function readableOn(bg: string): "#000000" | "#FFFFFF" {
  return contrastRatio(bg, "#000000") >= contrastRatio(bg, "#FFFFFF") ? "#000000" : "#FFFFFF";
}

/** Inline CSS variables for the app shell; empty when there's no brand colour. */
export function brandCssVars(b: Branding): Record<string, string> {
  const vars: Record<string, string> = {};
  if (b.primaryColor) {
    vars["--brand"] = b.primaryColor;
    vars["--brand-foreground"] = readableOn(b.primaryColor);
  }
  if (b.secondaryColor) vars["--brand-secondary"] = b.secondaryColor;
  return vars;
}
