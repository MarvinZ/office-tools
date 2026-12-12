import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { dateOf, numberOf, phoneKey, readWorkbook, sheetRows, suggestMapping } from "./bulk-import";
import { CLIENT_FIELDS, planClientImport, type ExistingClient } from "./client-import";
import { PRODUCT_FIELDS, planProductImport, type ExistingProduct } from "./product-import";

function sheet(aoa: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "S");
  return sheetRows(wb);
}

describe("reading files", () => {
  it("finds the header row, skips blank rows and reads CSV as typed", () => {
    const csv = new TextEncoder().encode("\nNombre completo,Teléfono,Fecha de nacimiento\nAna Mora,8888-1111,05/03/1990\n,,\nLuis,+506 7000 2222,\n");
    const s = sheetRows(readWorkbook(csv, "clientes.csv"));
    expect(s.headers).toEqual(["Nombre completo", "Teléfono", "Fecha de nacimiento"]);
    expect(s.rows.map((r) => r.row)).toEqual([3, 5]);
    expect(s.rows[0].cells[2]).toBe("05/03/1990"); // not turned into a US date
  });
  it("suggests columns by header, accents and case ignored", () => {
    const m = suggestMapping(["CÉDULA", "Nombre", "Correo electrónico", "Otra"], CLIENT_FIELDS);
    expect([m.idNumber, m.fullName, m.email, m.phone]).toEqual([0, 1, 2, null]);
  });
  it("cells", () => {
    expect(numberOf("₡12 500,50")).toBe(12500.5);
    expect(numberOf("12,500.50")).toBe(12500.5);
    expect(numberOf("1.250")).toBe(1250);
    expect(numberOf("abc")).toBeNaN();
    expect(dateOf("31/12/1990")).toBe("1990-12-31");
    expect(dateOf("31/02/1990")).toBe("invalid");
    expect(dateOf(33000)).toBe("1990-05-07");
    expect(phoneKey("+506 8888-1111")).toBe("88881111");
  });
});

describe("client import", () => {
  const existing: ExistingClient[] = [
    { id: "c1", fullName: "Ana Mora", phone: "8888 1111", email: null, idType: null, idNumber: null, birthDate: null, origin: null, locationId: null, notes: "VIP", status: "active" },
    { id: "c2", fullName: "Luis", phone: null, email: "luis@x.com", idType: null, idNumber: "1-1111-1111", birthDate: null, origin: null, locationId: null, notes: null, status: "active" },
    { id: "c3", fullName: "Eva", phone: null, email: null, idType: null, idNumber: "2-2222-2222", birthDate: null, origin: null, locationId: null, notes: null, status: "active" },
  ];
  const s = sheet([
    ["Nombre", "Teléfono", "Correo", "Identificación", "Fecha de nacimiento", "Sucursal", "Observaciones", "Estado"],
    ["Ana M.", "+506 8888-1111", "ana@x.com", "", "1990-03-05", "Centro", "Prefiere tarde", "activo"], // dup of c1 by phone
    ["Nuevo Cliente", "7000-0000", "", "", "", "", "", ""], // create
    ["", "6000-0000", "", "", "", "", "", ""], // missing name
    ["Mala", "123", "no-es-correo", "", "40/40/2000", "Luna", "", "quizás"], // many errors
    ["Otra vez", "7000 0000", "", "", "", "", "", ""], // same phone as row 3 in the file
    ["Ambiguo", "", "luis@x.com", "222222222", "", "", "", ""], // matches c2 (email) and c3 (ID)
  ]);
  const base = {
    sheet: s,
    mapping: suggestMapping(s.headers, CLIENT_FIELDS),
    existing,
    locations: [{ id: "L1", name: "Centro" }],
    decisions: {},
    today: "2026-12-03",
  };

  it("validates, detects duplicates and applies the default action", () => {
    const plan = planClientImport({ ...base, defaultAction: "skip" });
    expect(plan.rows.map((r) => [r.row, r.action])).toEqual([
      [2, "skip"],
      [3, "create"],
      [4, "error"],
      [5, "error"],
      [6, "error"],
      [7, "review"],
    ]);
    expect(plan.rows[0].duplicate).toEqual({ id: "c1", name: "Ana Mora", by: ["phone"] });
    expect(plan.rows[3].issues.map((i) => i.code).sort()).toEqual(["invalidDate", "invalidEmail", "invalidPhone", "invalidStatus", "unknownLocation"]);
    expect(plan.rows[4].issues.map((i) => i.code)).toEqual(["duplicateInFile"]);
    expect(plan.counts).toMatchObject({ create: 1, skip: 1, error: 3, review: 1 });
  });

  it("update overwrites, merge only fills what's missing and appends notes", () => {
    const upd = planClientImport({ ...base, defaultAction: "update" }).rows[0];
    expect(upd.action).toBe("update");
    expect(upd.changes).toMatchObject({ fullName: ["Ana Mora", "Ana M."], email: [null, "ana@x.com"], notes: ["VIP", "Prefiere tarde"], locationId: [null, "L1"] });
    expect(upd.changes.status).toBeUndefined(); // already active
    const merge = planClientImport({ ...base, defaultAction: "skip", decisions: { 2: "merge" } }).rows[0];
    expect(merge.action).toBe("merge");
    expect(merge.changes.fullName).toBeUndefined();
    expect(merge.changes.notes).toEqual(["VIP", "VIP\nPrefiere tarde"]);
    expect(merge.changes.birthDate).toEqual([null, "1990-03-05"]);
  });
});

describe("product import", () => {
  const existing: ExistingProduct[] = [
    { id: "p1", name: "Cera mate", sku: "CER-1", internalCode: null, barcode: "7501", description: null, category: null, brand: null, supplier: null, cost: 2000, price: 5000, cardPrice: null, collaboratorPrice: null, commissionAmount: 500, chargesIva: true, unit: "unidad", status: "active", stock: { L1: 10 } },
    { id: "p2", name: "Shampoo", sku: "SH-1", internalCode: null, barcode: null, description: null, category: null, brand: null, supplier: null, cost: null, price: 7000, cardPrice: null, collaboratorPrice: null, commissionAmount: 0, chargesIva: true, unit: null, status: "active", stock: {} },
  ];
  const s = sheet([
    ["SKU", "Código de barras", "Nombre", "Costo", "Precio base", "Cantidad", "Stock mínimo", "Sucursal"],
    ["CER-1", "", "Cera mate", 2100, 5000, 4, 2, ""],
    ["", "", "Gel nuevo", 1000, 3000, 6, "", ""],
    ["", "", "Sin precio", "", "", 1, "", ""],
    ["SH-1", "7501", "Mezcla", "", "", 1, "", ""], // codes of two products
    ["", "", "shampoo", "", "", 3, "", "Centro"], // by name
  ]);
  const base = {
    sheet: s,
    mapping: suggestMapping(s.headers, PRODUCT_FIELDS),
    locationId: "L1",
    updateStock: false,
    existing,
    locations: [{ id: "L1", name: "Centro" }],
    decisions: {},
    defaultAction: "skip" as const,
  };

  it("new products: creates with initial stock, existing follow the decision", () => {
    const plan = planProductImport({ ...base, mode: "new", decisions: { 2: "add" } });
    expect(plan.rows.map((r) => [r.row, r.action])).toEqual([[2, "add"], [3, "create"], [4, "error"], [5, "error"], [6, "skip"]]);
    expect(plan.rows[0].stock).toEqual({ before: 10, after: 14 });
    expect(plan.rows[1].stock).toEqual({ before: 0, after: 6 });
    expect(plan.rows[2].issues.map((i) => i.code)).toEqual(["missingPrice"]);
    expect(plan.rows[3].issues.map((i) => i.code)).toEqual(["ambiguousMatch"]);
    expect(plan.rows[4].issues.map((i) => i.code)).toEqual(["matchedByName"]);
  });

  it("warns (doesn't block) when the price is below the cost", () => {
    const s2 = sheet([["Nombre", "Costo", "Precio base"], ["Gel caro", 4000, 3000]]);
    const plan = planProductImport({ ...base, sheet: s2, mapping: suggestMapping(s2.headers, PRODUCT_FIELDS), mode: "new" });
    expect(plan.rows[0].action).toBe("create");
    expect(plan.rows[0].issues).toEqual([{ code: "priceBelowCost", field: "price", severity: "warning", values: { price: 3000, cost: 4000 } }]);
  });

  it("count replaces, add sums, unknown products are errors outside 'new'", () => {
    const count = planProductImport({ ...base, mode: "count" });
    expect(count.rows[0]).toMatchObject({ action: "count", stock: { before: 10, after: 4 } });
    expect(count.rows[1]).toMatchObject({ action: "error" });
    expect(count.rows[1].issues[0].code).toBe("notFound");
    expect(count.rows[4]).toMatchObject({ action: "count", productId: "p2", stock: { before: 0, after: 3 } });
    expect(planProductImport({ ...base, mode: "add" }).rows[0].stock).toEqual({ before: 10, after: 14 });
  });

  it("update changes data, not stock, unless asked", () => {
    const upd = planProductImport({ ...base, mode: "update" }).rows[0];
    expect(upd).toMatchObject({ action: "update", stock: null, changes: { cost: [2000, 2100] } });
    expect(upd.changes.price).toBeUndefined();
    const withStock = planProductImport({ ...base, mode: "update", updateStock: true }).rows[0];
    expect(withStock.stock).toEqual({ before: 10, after: 4 });
  });
});
