import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { isPlanReady, planClosingImport, type ImportBarber, type ImportPaymentMethod } from "./plan-import";

// Synthetic closing in the real template's layout (no client data).
function closing(opts: {
  b3?: number; // Excel serial for FACTURACION!B3
  services: unknown[][]; // rows from row 6: A ticket, B time, C person, D service, E amount, F %, G method
  outflows?: [string, string, number][]; // G who, J concept, L amount (rows 17+)
  credit?: [string, string, string, number][]; // G performer, I detail, J client, L amount (rows 30+)
  products?: [string, number, string, string, number][]; // G product, H qty, I person, K vendor, L amount (rows 40+)
  shift?: { system: number; counted: number }; // shift 1 cash
}): XLSX.WorkBook {
  const fact: unknown[][] = [["NOURA"], ["CONTROL FACTURACION DIARIA"], ["FECHA:", opts.b3 ?? null], [], ["#", "Hora", "Mini empresa", "Servicio", "Costo", "%", "Pago"], ...opts.services];
  const total = opts.services.reduce((n, r) => n + (typeof r[4] === "number" ? (r[4] as number) : 0), 0);
  fact.push([], [null, null, null, "TOTAL FACTURACION", total]);

  const gen = XLSX.utils.aoa_to_sheet([[]]);
  const set = (addr: string, v: unknown) => XLSX.utils.sheet_add_aoa(gen, [[v]], { origin: addr });
  set("I5", "KAREN");
  set("K5", "LESLY");
  set("C8", total);
  if (opts.shift) {
    set("C13", opts.shift.system);
    set("C19", opts.shift.counted);
    set("B25", "DIFERENCIA");
    set("C25", opts.shift.system - opts.shift.counted);
  }
  (opts.outflows ?? []).forEach(([who, concept, amount], i) => {
    set(`G${17 + i}`, who);
    set(`J${17 + i}`, concept);
    set(`L${17 + i}`, amount);
  });
  set("G25", "TOTAL");
  (opts.credit ?? []).forEach(([performer, detail, client, amount], i) => {
    set(`G${30 + i}`, performer);
    set(`I${30 + i}`, detail);
    set(`J${30 + i}`, client);
    set(`L${30 + i}`, amount);
  });
  set("G35", "TOTAL");
  (opts.products ?? []).forEach(([product, qty, person, vendor, amount], i) => {
    set(`G${40 + i}`, product);
    set(`H${40 + i}`, qty);
    set(`I${40 + i}`, person);
    set(`K${40 + i}`, vendor);
    set(`L${40 + i}`, amount);
  });
  set("G46", "TOTAL");

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, gen, "CIERRE GENERAL");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fact), "FACTURACION");
  return wb;
}

const BARBERS: ImportBarber[] = [
  { id: "ana", names: ["Ana"], fixedCommissionRate: 0.6 },
  { id: "beto", names: ["Beto", "Alberto"], fixedCommissionRate: null },
];
const METHODS: ImportPaymentMethod[] = [
  { id: "cash", code: "EFECTIVO", feeRate: 0 },
  { id: "card", code: "TARJETA", feeRate: 0.065 },
  { id: "sinpe", code: "SINPE MOVIL", feeRate: 0 },
  { id: "credit", code: "CREDITO", feeRate: 0 },
];
const NOV_14 = 46340; // Excel serial for 2026-11-14

function plan(wb: XLSX.WorkBook, fileName = "CIERRE 14-11-2026.xlsx", decisions = {}) {
  return planClosingImport({ workbook: wb, fileName, barbers: BARBERS, paymentMethods: METHODS, decisions });
}

describe("planClosingImport", () => {
  it("imports services; a % written against a fixed rate blocks until confirmed", () => {
    const wb = closing({
      b3: NOV_14,
      services: [
        ["1.", 0.5, "ANA", "CORTE", 4000, 0.5, "TARJETA"],
        ["2.", 0.0583333, "alberto", "BLOWER", 9000, 0.6, "SINPE"],
        ["3.", null, "METERSA", "NAVAJAS", 1130, 1, "CREDITO"],
      ],
    });
    const blocked = plan(wb);
    expect(isPlanReady(blocked)).toBe(false);
    expect(blocked.rateConflicts).toEqual([{ sourceRow: 6, barberId: "ana", written: 0.5, fixed: 0.6 }]);
    const p = plan(wb, undefined, { confirmFixedRates: true });
    expect(isPlanReady(p)).toBe(true);
    expect(p.businessDate).toBe("2026-11-14");
    expect(p.activities).toHaveLength(2);
    expect(p.activities[0]).toMatchObject({ barberId: "ana", commissionRate: 0.6, writtenRate: 0.5, paymentMethodId: "card", feeRate: 0.065 });
    expect(p.activities[1]).toMatchObject({ barberId: "beto", commissionRate: 0.6, time: "13:24" }); // 1:24 typed without pm
    expect(p.warnings).toContainEqual({ code: "rate_differs", sourceRow: 6, barberId: "ana", values: { written: 0.5, applied: 0.6 } });
    expect(p.totals).toMatchObject({ billed: 14130, services: 13000, supplier: 1130 });
  });

  it("MAI-01: Maicol's lines written at 50 % (his IVA-bearing share of 100 %) import without a question", () => {
    const wb = closing({ b3: NOV_14, services: [["1.", null, "MAICOL", "CORTE", 6000, 0.5, "EFECTIVO"], ["2.", null, "MAICOL", "BARBA", 3000, 1, "EFECTIVO"]] });
    const maicol: ImportBarber = { id: "maicol", names: ["Maicol"], fixedCommissionRate: 1, ivaBaseRate: 0.5 };
    const p = planClosingImport({ workbook: wb, fileName: "CIERRE 14-11-2026.xlsx", barbers: [...BARBERS, maicol], paymentMethods: METHODS });
    expect(p.rateConflicts).toEqual([]);
    expect(isPlanReady(p)).toBe(true);
    // Stored at 100 %: the engine pays 50 % with IVA + 50 % complement (MAI-02: never doubled).
    expect(p.activities.map((a) => a.commissionRate)).toEqual([1, 1]);
    // Any other % (e.g. 60 %) for him is still a question.
    const other = planClosingImport({ workbook: closing({ b3: NOV_14, services: [["1.", null, "MAICOL", "CORTE", 6000, 0.6, "EFECTIVO"]] }), fileName: "CIERRE 14-11-2026.xlsx", barbers: [maicol], paymentMethods: METHODS });
    expect(other.rateConflicts).toHaveLength(1);
  });

  it("blocks on unknown names until someone decides who they are", () => {
    const wb = closing({ services: [["1.", null, "LUIS", "CORTE", 4000, 0.5, "EFECTIVO"]] });
    const first = plan(wb);
    expect(isPlanReady(first)).toBe(false);
    expect(first.unknownNames).toEqual([{ key: "LUIS", written: "LUIS", where: "services", rows: [6] }]);
    expect(plan(wb, undefined, { names: { LUIS: "beto" } }).activities[0].barberId).toBe("beto");
    const ignored = plan(wb, undefined, { names: { LUIS: "ignore" } });
    expect(isPlanReady(ignored)).toBe(true);
    expect(ignored.activities).toHaveLength(0);
  });

  it("deducts outflows made out to a professional; others stay salon unless assigned", () => {
    const wb = closing({
      services: [],
      outflows: [
        ["VALE BETO", "VALE", 5000],
        ["ANA", "CHAMPU SALON", 1800],
        ["VALE ANA TINTE", "VALE", 17000],
        ["ANA JEFA", "VALE", 575],
        ["SALIDA SALON", "PASTA", 2365],
      ],
    });
    const p = plan(wb);
    expect(p.deductions.map((d) => [d.barberId, d.amount])).toEqual([["beto", 5000], ["ana", 1800]]);
    expect(p.openOutflows.map((o) => [o.who, o.suggestedBarberId])).toEqual([
      ["VALE ANA TINTE", "ana"],
      ["ANA JEFA", "ana"],
      ["SALIDA SALON", null],
    ]);
    expect(p.totals.salonOutflows).toBe(17000 + 575 + 2365);
    // Assigning the product vale to Ana (and leaving "ANA JEFA" as salon) moves it.
    const decided = plan(wb, undefined, { outflows: { "19": "ana" } });
    expect(decided.deductions.find((d) => d.sourceRow === 19)).toMatchObject({ barberId: "ana", amount: 17000 });
  });

  it("services on credit are deducted from the professional who received them", () => {
    const wb = closing({
      services: [],
      credit: [
        ["ANA", "CORTE", "BETO", 4500],
        ["BETO", "CORTE NIÑO", "LESLIE", 3500],
      ],
    });
    // An unknown receiver is a question, never skipped silently (Genesis G, Nov 2026).
    const asked = plan(wb);
    expect(isPlanReady(asked)).toBe(false);
    expect(asked.unknownNames).toEqual([{ key: "LESLIE", written: "LESLIE", where: "credit", rows: [31] }]);
    const p = plan(wb, undefined, { names: { LESLIE: "ignore" } });
    expect(isPlanReady(p)).toBe(true);
    expect(p.deductions).toEqual([
      { barberId: "beto", sourceRow: 30, amount: 4500, note: "CORTE · ANA", category: "service_received" },
    ]);
    expect(p.warnings).toContainEqual({
      code: "service_received_by_non_professional",
      sourceRow: 31,
      values: { client: "LESLIE", amount: 3500 },
    });
  });

  it("products on credit become deductions for the professional", () => {
    const p = plan(closing({ services: [], products: [["NAVAJAS", 2, "Ana", "METERASA", 1130]] }));
    expect(p.productCredits).toEqual([{ barberId: "ana", sourceRow: 40, description: "NAVAJAS", quantity: 2, amount: 1130 }]);
  });

  it("blocks when the date inside the file isn't the file name's date, until one is chosen", () => {
    // The real case: "CIERRE 21-10- 2026" holding 21 Nov was imported into October.
    const wb = closing({ b3: NOV_14, services: [] });
    const blocked = plan(wb, "CIERRE 14-10- 2026.xlsx");
    expect(isPlanReady(blocked)).toBe(false);
    expect(blocked.dateConflict).toEqual({ fileDate: "2026-10-14", internalDate: "2026-11-14" });
    const p = plan(wb, "CIERRE 14-10- 2026.xlsx", { date: "2026-11-14" });
    expect(isPlanReady(p)).toBe(true);
    expect(p.businessDate).toBe("2026-11-14");
    expect(p.warnings).toContainEqual({ code: "internal_date_mismatch", values: { fileDate: "2026-10-14", internalDate: "2026-11-14" } });
    // A date that is neither of the two doesn't resolve it.
    expect(plan(wb, "CIERRE 14-10- 2026.xlsx", { date: "2026-12-01" }).dateConflict).not.toBeNull();
  });

  it("reads every row of a section down to its TOTAL, wherever it is (Joshua's extra row)", () => {
    const wb = closing({
      services: [],
      products: [
        ["A", 1, "Ana", "X", 100],
        ["B", 1, "Ana", "X", 200],
        ["C", 1, "Ana", "X", 300],
        ["D", 1, "Ana", "X", 400],
        ["E", 1, "Ana", "X", 500],
        ["F", 1, "Ana", "X", 600],
      ],
    });
    const ws = wb.Sheets["CIERRE GENERAL"];
    // A seventh row typed where TOTAL used to be, TOTAL pushed one row down.
    XLSX.utils.sheet_add_aoa(ws, [["G", 1, "Ana", null, "X", 1130]], { origin: "G46" });
    XLSX.utils.sheet_add_aoa(ws, [["TOTAL"]], { origin: "G47" });
    const p = plan(wb);
    expect(p.productCredits.map((c) => [c.sourceRow, c.amount])).toContainEqual([46, 1130]);
    expect(p.productCredits).toHaveLength(7);
  });

  it("finds a section by its header when rows were inserted above it", () => {
    const wb = XLSX.utils.book_new();
    const gen = XLSX.utils.aoa_to_sheet([[]]);
    const set = (addr: string, v: unknown) => XLSX.utils.sheet_add_aoa(gen, [[v]], { origin: addr });
    set("G38", "SALIDAS ( SE INDICA POR QUE Y A QUIEN SE LE DIO)");
    set("G40", "VALE BETO");
    set("L40", 5000);
    set("G41", "TOTAL");
    set("G44", "VENTA PRODUCTO A CREDITO");
    set("G46", "NAVAJAS");
    set("H46", 1);
    set("I46", "Ana");
    set("L46", 1130);
    set("G47", "TOTAL");
    XLSX.utils.book_append_sheet(wb, gen, "CIERRE GENERAL");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["NOURA"], [], ["FECHA:", NOV_14], [], ["#"]]), "FACTURACION");
    const p = plan(wb);
    expect(p.deductions).toEqual([{ barberId: "beto", sourceRow: 40, amount: 5000, note: "VALE BETO", category: "vale" }]);
    expect(p.productCredits).toEqual([{ barberId: "ana", sourceRow: 46, description: "NAVAJAS", quantity: 1, amount: 1130 }]);
  });

  it("reports a cash shortfall per shift and cashier", () => {
    const p = plan(closing({ services: [], shift: { system: 100000, counted: 98500 } }));
    expect(p.shifts).toEqual([{ shift: 1, cashier: "KAREN", system: 100000, counted: 98500, difference: 1500 }]);
    expect(p.warnings).toContainEqual({ code: "cash_difference", values: { shift: 1, cashier: "KAREN", amount: 1500 } });
  });
});
