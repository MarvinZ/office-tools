import { describe, expect, it } from "vitest";
import { countDifferences, kardex, type KardexMovement } from "./inventory";

const mv = (day: string, quantity: number, kind = "sale"): KardexMovement => ({
  id: `${day}:${quantity}`,
  createdAt: new Date(`${day}T15:00:00Z`),
  kind,
  quantity,
  note: null,
  createdBy: "u",
});

describe("kardex (master spec §10)", () => {
  const moves = [mv("2026-12-03", -1), mv("2026-12-01", 10, "import_initial"), mv("2026-12-05", 0.5, "purchase"), mv("2026-12-10", -2)];

  it("orders oldest first with the running balance", () => {
    const k = kardex(moves);
    expect(k.rows.map((r) => [r.kind, r.balance])).toEqual([["import_initial", 10], ["sale", 9], ["purchase", 9.5], ["sale", 7.5]]);
    expect(k.opening).toBe(0);
    expect(k.closing).toBe(7.5);
  });

  it("a date range keeps the balance and reports the opening", () => {
    const k = kardex(moves, { from: "2026-12-04", to: "2026-12-06", dateOf: (d) => d.toISOString().slice(0, 10) });
    expect(k.opening).toBe(9);
    expect(k.rows.map((r) => r.balance)).toEqual([9.5]);
    expect(k.closing).toBe(9.5);
  });
});

describe("physical count", () => {
  it("keeps only counted lines that differ, with exact thousandths", () => {
    expect(
      countDifferences([
        { productId: "a", system: 10, counted: 8 },
        { productId: "b", system: 3, counted: 3 },
        { productId: "c", system: 1.1, counted: null },
        { productId: "d", system: 0.1, counted: 0.3 },
      ])
    ).toEqual([
      { productId: "a", system: 10, counted: 8, difference: -2 },
      { productId: "d", system: 0.1, counted: 0.3, difference: 0.2 },
    ]);
  });
});
