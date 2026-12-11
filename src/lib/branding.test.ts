import { describe, expect, it } from "vitest";
import { brandCssVars, contrastRatio, normalizeHex, NOURA_COLORS, readableOn } from "./branding";

describe("branding", () => {
  it("accepts 6-digit hex with or without #, rejects anything else (IV-05)", () => {
    expect(normalizeHex("#7b8f84")).toBe("#7B8F84");
    expect(normalizeHex("8F887B")).toBe("#8F887B");
    expect(normalizeHex("#FFF")).toBeNull();
    expect(normalizeHex("verde")).toBeNull();
    expect(normalizeHex("")).toBeNull();
  });

  it("picks a readable text colour on the brand colour (IV-06)", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
    expect(readableOn("#000000")).toBe("#FFFFFF");
    expect(readableOn("#FFFFFF")).toBe("#000000");
    const on = readableOn(NOURA_COLORS.primary);
    expect(contrastRatio(NOURA_COLORS.primary, on)).toBeGreaterThanOrEqual(4.5);
  });

  it("only sets variables for the colours given", () => {
    expect(brandCssVars({ displayName: null, logoUrl: null, primaryColor: null, secondaryColor: null })).toEqual({});
    expect(brandCssVars({ displayName: null, logoUrl: null, primaryColor: "#7B8F84", secondaryColor: "#8F887B" })).toEqual({
      "--brand": "#7B8F84",
      "--brand-foreground": "#000000",
      "--brand-secondary": "#8F887B",
    });
  });
});
