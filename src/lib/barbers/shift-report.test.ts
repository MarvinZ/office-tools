import { describe, expect, it } from "vitest";
import {
  availableForDeposit,
  consolidatedRows,
  filterShifts,
  filtersQuery,
  parseReportFilters,
  presetRange,
  SHIFT_CONCEPTS,
  shiftWarnings,
  sumFigures,
  totalsByCashier,
  type ShiftRow,
} from "./shift-report";

function shift(p: Partial<ShiftRow>): ShiftRow {
  const zero = Object.fromEntries(SHIFT_CONCEPTS.map((k) => [k, 0])) as Record<(typeof SHIFT_CONCEPTS)[number], number>;
  return {
    ...zero,
    voidedCount: 0,
    id: "s",
    locationId: "L1",
    businessDate: "2026-12-01",
    shiftNumber: 1,
    cashierName: "Ana",
    status: "closed",
    handedTo: null,
    ...p,
  };
}

describe("consolidated day", () => {
  it("adds every concept across shifts without float drift", () => {
    const a = shift({ totalSales: 10000.1, cash: 5000.1, difference: 100, countedCash: null });
    const b = shift({ totalSales: 20000.2, cash: 0.2, difference: -50, countedCash: 300 });
    const total = sumFigures([a, b]);
    expect(total.totalSales).toBe(30000.3);
    expect(total.cash).toBe(5000.3);
    expect(total.difference).toBe(50);
    expect(total.countedCash).toBe(300); // null counts as 0
    const rows = consolidatedRows([a, b]);
    expect(rows.map((r) => r.key)).toEqual([...SHIFT_CONCEPTS]);
    expect(rows.find((r) => r.key === "countedCash")!.values).toEqual([null, 300]);
  });
});

describe("closings report", () => {
  it("counts only cash handed to the admin or deposited, from closed shifts", () => {
    expect(
      availableForDeposit([
        shift({ handedOver: 1000, handedTo: "admin" }),
        shift({ handedOver: 2000, handedTo: "deposit" }),
        shift({ handedOver: 4000, handedTo: "next_shift" }),
        shift({ handedOver: 8000, handedTo: "admin", status: "open" }),
      ])
    ).toBe(3000);
  });

  it("groups cashiers by name ignoring case and spaces", () => {
    const totals = totalsByCashier([
      shift({ cashierName: "Ana Mora", totalSales: 100, difference: 10 }),
      shift({ cashierName: " ana  mora ", totalSales: 50 }),
      shift({ cashierName: "Luis", totalSales: 500 }),
    ]);
    expect(totals.map((t) => [t.cashierName, t.shifts, t.totalSales, t.difference])).toEqual([
      ["Luis", 1, 500, 0],
      ["Ana Mora", 2, 150, 10],
    ]);
  });

  it("quick ranges", () => {
    const today = "2026-12-03"; // Thursday
    expect(presetRange("today", today)).toEqual({ from: today, to: today });
    expect(presetRange("yesterday", today)).toEqual({ from: "2026-12-02", to: "2026-12-02" });
    expect(presetRange("week", today)).toEqual({ from: "2026-11-30", to: today });
    expect(presetRange("week", "2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" }); // Sunday
    expect(presetRange("month", today)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("firstHalf", today)).toEqual({ from: "2026-12-01", to: "2026-12-15" });
    expect(presetRange("secondHalf", "2026-02-10")).toEqual({ from: "2026-02-16", to: "2026-02-28" });
  });

  it("warns about missing shifts on operating days and shifts left open", () => {
    const w = shiftWarnings({
      from: "2026-11-29", // Sunday
      to: "2026-12-03",
      today: "2026-12-03",
      locationIds: ["L1"],
      closedWeekdays: [0],
      shifts: [
        shift({ businessDate: "2026-11-30" }),
        shift({ businessDate: "2026-12-02", status: "open", shiftNumber: 2, cashierName: "Ana" }),
      ],
    });
    // Sunday is closed, today can still open: only 1 Dec is missing.
    expect(w).toEqual([
      { kind: "missing", date: "2026-12-01", locationId: "L1" },
      { kind: "open", date: "2026-12-02", locationId: "L1", shiftNumber: 2, cashierName: "Ana" },
    ]);
  });
});


describe("report filters", () => {
  it("defaults to the current fortnight half and round-trips", () => {
    const f = parseReportFilters({}, "2026-12-20");
    expect([f.preset, f.from, f.to]).toEqual(["secondHalf", "2026-12-16", "2026-12-31"]);
    const custom = parseReportFilters({ from: "2026-12-10", to: "2026-12-01", shift: "2", method: "card", status: "bogus" }, "2026-12-20");
    expect([custom.preset, custom.from, custom.to, custom.shiftNumber, custom.method, custom.status]).toEqual([
      null, "2026-12-01", "2026-12-10", 2, "card", null,
    ]);
    expect(parseReportFilters(Object.fromEntries(new URLSearchParams(filtersQuery(custom))), "2026-12-20")).toEqual(custom);
  });

  it("filters by cashier, shift, method and status", () => {
    const list = [
      shift({ id: "a", cashierName: "Ana", shiftNumber: 1, card: 100 }),
      shift({ id: "b", cashierName: "Luis", shiftNumber: 2, difference: 50 }),
      shift({ id: "c", cashierName: "ana", shiftNumber: 2, status: "open", difference: null }),
    ];
    const ids = (f: Parameters<typeof filterShifts>[1]) => filterShifts(list, f).map((s) => s.id);
    const none = { cashier: null, shiftNumber: null, method: null, status: null };
    expect(ids({ ...none, cashier: "ANA" })).toEqual(["a", "c"]);
    expect(ids({ ...none, shiftNumber: 2 })).toEqual(["b", "c"]);
    expect(ids({ ...none, method: "card" })).toEqual(["a"]);
    expect(ids({ ...none, status: "withDifference" })).toEqual(["b"]);
    expect(ids({ ...none, status: "open" })).toEqual(["c"]);
  });
});
