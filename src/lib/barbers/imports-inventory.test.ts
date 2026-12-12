import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { errorsWorkbook, sheetRows, suggestMapping, type StoredRow } from "./bulk-import";
import { CLIENT_FIELDS, planClientImport, type ExistingClient } from "./client-import";
import { PRODUCT_FIELDS, planProductImport, type ExistingProduct } from "./product-import";
import { stockChangeProblem, type StockChange } from "./inventory";
import { blocksOn, freeIntervals, fitsAt, locationHoursOn, slotConflicts, workingOn, type BlockRow } from "./agenda";

function sheet(aoa: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "S");
  return sheetRows(wb);
}

describe("client import edge cases", () => {
  const existing: ExistingClient[] = [
    { id: "c1", fullName: "Ana", phone: "50688881111", email: null, idType: null, idNumber: null, birthDate: null, origin: null, locationId: null, notes: null, status: "active" },
  ];
  const s = sheet([
    ["Nombre", "Teléfono", "Correo", "Fecha de nacimiento"],
    ["Ana", "8888-1111", "", ""], // same phone, written without 506
    ["Futuro", "7000-0001", "", "2030-01-01"],
    ["Sin contacto", "", "", ""],
  ]);
  const plan = planClientImport({
    sheet: s,
    mapping: suggestMapping(s.headers, CLIENT_FIELDS),
    existing,
    locations: [],
    decisions: {},
    defaultAction: "update",
    today: "2026-12-03",
  });

  it("matches phones with or without the 506 prefix; no changes means skip", () => {
    expect(plan.rows[0].duplicate?.id).toBe("c1");
    expect(plan.rows[0].action).toBe("skip"); // nothing new to write
  });
  it("a birth date in the future is an error", () => {
    expect(plan.rows[1]).toMatchObject({ action: "error" });
    expect(plan.rows[1].issues.map((i) => i.code)).toEqual(["futureDate"]);
  });
  it("no phone and no email is only a warning", () => {
    expect(plan.rows[2].action).toBe("create");
    expect(plan.rows[2].issues).toEqual([{ code: "noContact", severity: "warning" }]);
    expect(plan.counts.warnings).toBe(1);
  });
});

describe("product import edge cases", () => {
  const existing: ExistingProduct[] = [
    { id: "p1", name: "Cera", sku: "CER-1", internalCode: null, barcode: null, description: null, category: null, brand: null, supplier: null, cost: null, price: 5000, cardPrice: null, collaboratorPrice: null, commissionAmount: 0, chargesIva: true, unit: null, status: "active", stock: { L1: 2 } },
  ];
  const s = sheet([
    ["SKU", "Nombre", "Precio", "Cantidad", "Cobra IVA", "Sucursal"],
    ["CER-1", "", "", "", "", ""], // add without quantity
    ["CER-1", "", "", 3, "", ""], // same product again
    ["NEW-1", "Nuevo", -5, 1, "", ""], // negative price
    ["NEW-2", "Otro", 100, 1, "talvez", ""], // bad yes/no
  ]);
  const base = {
    sheet: s,
    mapping: suggestMapping(s.headers, PRODUCT_FIELDS),
    updateStock: false,
    existing,
    locations: [{ id: "L1", name: "Centro" }],
    decisions: {},
    defaultAction: "skip" as const,
  };

  it("adding stock needs a quantity; the same product twice in a file is an error", () => {
    const plan = planProductImport({ ...base, mode: "add", locationId: "L1" });
    expect(plan.rows[0].issues.map((i) => i.code)).toEqual(["missingQuantity"]);
    expect(plan.rows[1].issues.map((i) => i.code)).toEqual(["duplicateInFile"]);
  });
  it("stock needs a location (the row's or the default)", () => {
    const one = sheet([
      ["SKU", "Cantidad", "Sucursal"],
      ["CER-1", 3, ""],
      ["CER-1", 3, "Centro"],
    ]);
    const plan = planProductImport({ ...base, sheet: one, mapping: suggestMapping(one.headers, PRODUCT_FIELDS), mode: "count", locationId: null });
    expect(plan.rows[0].issues.map((i) => i.code)).toEqual(["missingLocation"]);
  });
  it("negative numbers and unreadable yes/no are errors on their field", () => {
    const plan = planProductImport({ ...base, mode: "new", locationId: "L1" });
    expect(plan.rows[2].issues).toContainEqual(expect.objectContaining({ code: "negativeNumber", field: "price" }));
    expect(plan.rows[3].issues).toContainEqual(expect.objectContaining({ code: "invalidYesNo", field: "chargesIva" }));
    expect(plan.rows.slice(2).every((r) => r.action === "error")).toBe(true);
  });
});

describe("errors file", () => {
  const rows: StoredRow[] = [
    { row: 2, action: "create", name: "Ana", issues: [], values: { fullName: "Ana" } },
    { row: 3, action: "error", name: "Mala", issues: [{ code: "invalidEmail", field: "email", severity: "error", values: { value: "x" } }], values: { fullName: "Mala", email: "x" } },
    { row: 4, action: "review", name: "Dudosa", issues: [{ code: "ambiguousDuplicate", severity: "warning", values: { count: 2 } }], values: { fullName: "Dudosa", vip: true } },
  ];
  const buf = errorsWorkbook(rows, {
    sheet: "Errores",
    row: "Fila",
    name: "Nombre",
    result: "Resultado",
    causes: "Motivo",
    action: (a) => a.toUpperCase(),
    field: (k) => `[${k}]`,
    issue: (i) => `${i.code}:${JSON.stringify(i.values ?? {})}`,
  });
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(XLSX.read(buf).Sheets["Errores"], { header: 1 });

  it("lists only rows not written, with translated causes and their values", () => {
    expect(aoa[0]).toEqual(["Fila", "Nombre", "Resultado", "Motivo", "[fullName]", "[email]", "[vip]"]);
    expect(aoa.length).toBe(3);
    expect(aoa[1]).toEqual([3, "Mala", "ERROR", '[email]: invalidEmail:{"value":"x"}', "Mala", "x", ""]);
    expect(aoa[2].slice(0, 5)).toEqual([4, "Dudosa", "REVIEW", 'ambiguousDuplicate:{"count":2}', "Dudosa"]);
    expect(aoa[2][6]).toBe("✓");
  });
});

describe("stock changes", () => {
  const c = (over: Partial<StockChange>): StockChange => ({ kind: "purchase", productId: "p", locationId: "L1", quantity: 1, ...over });
  it("purchases need a positive quantity", () => {
    expect(stockChangeProblem(c({ quantity: 0 }), 5)?.code).toBe("quantityInvalid");
    expect(stockChangeProblem(c({ quantity: -1 }), 5)?.code).toBe("quantityInvalid");
    expect(stockChangeProblem(c({ quantity: 3 }), 0)).toBeNull();
  });
  it("adjustments need a reason and can't go below zero", () => {
    expect(stockChangeProblem(c({ kind: "adjustment", quantity: -1 }), 5)?.code).toBe("reasonRequired");
    expect(stockChangeProblem(c({ kind: "adjustment", quantity: -2, reason: "damaged" }), 2)).toBeNull();
    expect(stockChangeProblem(c({ kind: "adjustment", quantity: -2.001, reason: "damaged" }), 2)).toEqual({ code: "notEnoughStock", values: { available: 2 } });
    expect(stockChangeProblem(c({ kind: "adjustment", quantity: 4, reason: "countCorrection" }), -3)).toBeNull();
  });
  it("transfers go to another location and only move what's there", () => {
    expect(stockChangeProblem(c({ kind: "transfer", quantity: 1 }), 5)?.code).toBe("invalidInput");
    expect(stockChangeProblem(c({ kind: "transfer", quantity: 1, toLocationId: "L1" }), 5)?.code).toBe("invalidInput");
    expect(stockChangeProblem(c({ kind: "transfer", quantity: 6, toLocationId: "L2" }), 5)?.code).toBe("notEnoughStock");
    expect(stockChangeProblem(c({ kind: "transfer", quantity: 5, toLocationId: "L2" }), 5)).toBeNull();
  });
});

describe("agenda edge cases", () => {
  const block = (over: Partial<BlockRow>): BlockRow => ({ id: "b", kind: "lunch", dateFrom: "2026-12-01", dateTo: null, weekdays: null, startMinute: 720, endMinute: 780, skipDates: [], ...over });

  it("special hours on a date range replace the weekday's", () => {
    const closures = [{ dateFrom: "2026-12-24", dateTo: "2026-12-24", openMinute: 540, closeMinute: 780 }];
    expect(locationHoursOn("2026-12-24", [], closures)).toEqual({ start: 540, end: 780 });
    expect(locationHoursOn("2026-12-23", [], closures)).toEqual({ start: 540, end: 1140 });
  });
  it("a slot that only overlaps the end of lunch still conflicts; one ending at lunch fits", () => {
    const blocks = blocksOn("2026-12-03", [block({})]);
    const open = { start: 540, end: 1140 };
    expect(slotConflicts({ slot: { start: 750, end: 810 }, open, working: null, blocks, appointments: [] }).map((c) => c.kind)).toEqual(["block"]);
    expect(slotConflicts({ slot: { start: 690, end: 720 }, open, working: null, blocks, appointments: [] })).toEqual([]);
  });
  it("split shifts: a service can't straddle the gap", () => {
    const working = workingOn("2026-12-03", "L1", [
      { locationId: "L1", weekday: 4, startMinute: 540, endMinute: 720, validFrom: null, validTo: null },
      { locationId: "L1", weekday: 4, startMinute: 780, endMinute: 1080, validFrom: null, validTo: null },
    ]);
    const free = freeIntervals({ open: { start: 540, end: 1140 }, working, blocks: [], appointments: [] });
    expect(free).toEqual([{ start: 540, end: 720 }, { start: 780, end: 1080 }]);
    expect(fitsAt(690, 60, free)).toBe(false);
    expect(fitsAt(660, 60, free)).toBe(true);
    expect(slotConflicts({ slot: { start: 690, end: 750 }, open: { start: 540, end: 1140 }, working, blocks: [], appointments: [] }).map((c) => c.kind)).toEqual(["outsideSchedule"]);
  });
  it("a block whose date range ended no longer applies", () => {
    expect(blocksOn("2026-12-10", [block({ dateTo: "2026-12-05" })])).toEqual([]);
  });
});

describe("Brayan Dec 2026 rules", () => {
  it("an alias or full name wins over another person's first name", async () => {
    const { matchPerson } = await import("./closing-import/normalize");
    const people = [
      { id: "guevara", names: ["GENESIS GUEVARA", "GENESIS", "GENESIS G"], firstNames: ["GENESIS"] },
      { id: "salas", names: ["GENESIS SALAS"], firstNames: ["GENESIS"] },
      { id: "brayan", names: ["BRAYAN RAMIREZ"], firstNames: ["BRAYAN"] },
      { id: "maicol", names: ["MAICOL RAMIREZ"], firstNames: ["MAICOL"] },
    ];
    expect(matchPerson("Genesis", people)).toBe("guevara");
    expect(matchPerson("genesis salas", people)).toBe("salas");
    expect(matchPerson("BRAYAN", people)).toBe("brayan");
    expect(matchPerson("RAMIREZ", people)).toBeNull();
  });
  it("only assigned services can be billed or booked; none assigned = none", async () => {
    const { serviceAuthorizationProblem } = await import("./agenda");
    expect(serviceAuthorizationProblem([], ["s1"])).toBe("noServicesAssigned");
    expect(serviceAuthorizationProblem(["s1"], ["s1", "s2"])).toBe("serviceNotAuthorized");
    expect(serviceAuthorizationProblem(["s1", "s2"], ["s2"])).toBeNull();
  });
});
