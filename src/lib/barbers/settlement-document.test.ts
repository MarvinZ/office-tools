import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  buildReceiptWorkbook,
  buildSettlementWorkbook,
  settlementDocLines,
  type ReceiptLabels,
  type WorkbookBarber,
  type WorkbookLabels,
} from "./settlement-document";
import type { BarberSettlement } from "./settlement";

const ZERO: BarberSettlement = {
  serviceCount: 0, daysWorked: 0, grossCharged: 0, serviceIncome: 0, addition: 0, cardBase: 0, cardFee: 0, maintenance: 0,
  productCredit: 0, vales: 0, carryOver: 0, warrantyClawback: 0, servicesReceived: 0, totalExpenses: 0, net: 0, netBillable: 0, ivaBase: 0, iva: 0, ivaPaid: 0, ivaInformative: false,
  invoice: 0, nonInvoiced: 0, tips: 0, transfer: 0, shortfall: 0, shortfallToSalary: false, byRate: [],
};

function barber(id: string, name: string, s: Partial<BarberSettlement>): WorkbookBarber {
  return { ...ZERO, ...s, barberId: id, barberName: name, idNumber: null, iban: null };
}

const labels: WorkbookLabels = {
  summarySheet: "Summary",
  transfersSheet: "Transfers",
  title: "T",
  status: "S",
  summaryHeaders: ["h"],
  total: "Total",
  transferHeaders: ["a", "b", "c", "d"],
  servicesLabel: "Services",
  daysLabel: "Days",
  idNumberLabel: "ID",
  ibanLabel: "IBAN",
  line: (k) => k,
  shortfall: (n) => `short ${n}`,
  mixedSheet: "Mixed",
  mixedHeaders: ["a", "b", "c", "d", "e"],
};

describe("settlementDocLines", () => {
  it("omits a zero addition and ends on the transfer", () => {
    const lines = settlementDocLines({ ...ZERO, transfer: 100 });
    expect(lines.map((l) => l.key)).not.toContain("addition");
    expect(lines.at(-1)).toMatchObject({ key: "transfer", amount: 100, strong: true });
  });

  it("a negative net shows billable net 0 and the pending balance apart (Brayan, Dec 2026)", () => {
    const lines = settlementDocLines({ ...ZERO, net: -105900, netBillable: 0, shortfall: 105900 });
    expect(lines.map((l) => [l.key, l.amount]).filter(([k]) => ["net", "netBillable", "shortfall", "invoice"].includes(String(k)))).toEqual([
      ["net", -105900],
      ["netBillable", 0],
      ["shortfall", 105900],
      ["invoice", 0],
    ]);
    expect(settlementDocLines({ ...ZERO, net: 100, netBillable: 100 }).some((l) => l.key === "shortfall")).toBe(false);
  });

  it("marks informative IVA as not added", () => {
    expect(settlementDocLines({ ...ZERO, iva: 13, ivaInformative: true }).find((l) => l.key === "iva")?.sign).toBe("=");
    expect(settlementDocLines({ ...ZERO, iva: 13 }).find((l) => l.key === "iva")?.sign).toBe("+");
  });

  it("Maicol (MAI-07): 50 % taxable − deductions = taxable net, IVA, then the highlighted complement", () => {
    const maicol = {
      ...ZERO, serviceIncome: 523893.81, taxableIncome: 261946.9, cardFee: 6695, maintenance: 12000, productCredit: 16410, vales: 12800,
      totalExpenses: 47905, net: 475988.81, netBillable: 475988.8, ivaBase: 214041.9, iva: 27825.45, ivaPaid: 27825.45,
      invoice: 241867.35, nonInvoiced: 261946.9, transfer: 503814.25,
    };
    const lines = settlementDocLines(maicol, "receipt");
    expect(lines.map((l) => [l.key, l.amount])).toEqual([
      ["taxableIncome", 261946.9], ["cardFee", 6695], ["maintenance", 12000], ["productCredit", 16410], ["vales", 12800],
      ["netTaxable", 214041.9], ["iva", 27825.45], ["invoice", 241867.35], ["complement", 261946.9], ["tips", 0], ["transfer", 503814.25],
    ]);
    expect(lines.find((l) => l.key === "complement")?.highlight).toBe(true);
    // A negative net falls back to the usual layout with the pending balance.
    expect(settlementDocLines({ ...maicol, net: -10, ivaBase: -10 }).some((l) => l.key === "complement")).toBe(false);
  });
});

describe("buildSettlementWorkbook", () => {
  const totals = { serviceCount: 0, serviceIncome: 0, addition: 0, cardBase: 0, cardFee: 0, maintenance: 0, productCredit: 0,
    vales: 0, carryOver: 0, warrantyClawback: 0, servicesReceived: 0, net: 0, netBillable: 0, nonInvoiced: 0, iva: 0, invoice: 0, tips: 0,
    transfer: 0, shortfall: 0 };

  it("has summary, transfers and one sheet per barber with safe unique names", () => {
    const wb = buildSettlementWorkbook(
      [barber("1", "Ana", { transfer: 50 }), barber("2", "Ana", {}), barber("3", "A/B:C", {})],
      totals,
      labels
    );
    expect(wb.SheetNames).toEqual(["Summary", "Transfers", "Ana", "Ana (2)", "A B C"]);
  });

  it("adds a Mixed sheet only for barbers paid at more than one rate", () => {
    const zoe = barber("1", "Zoe", {
      byRate: [
        { rate: 0.5, count: 2, grossCharged: 22600, income: 10000 },
        { rate: 0.65, count: 1, grossCharged: 11300, income: 6500 },
      ],
    });
    const single = barber("2", "Ana", { byRate: [{ rate: 0.5, count: 1, grossCharged: 11300, income: 5000 }] });
    const wb = buildSettlementWorkbook([zoe, single], totals, labels);
    expect(wb.SheetNames).toContain("Mixed");
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Mixed, { header: 1 });
    expect(rows.slice(3)).toEqual([["Zoe", "50%", 2, 22600, 10000], ["", "65%", 1, 11300, 6500]]);
    expect(buildSettlementWorkbook([single], totals, labels).SheetNames).not.toContain("Mixed");
  });

  it("lists only barbers owed money on the transfer sheet", () => {
    const wb = buildSettlementWorkbook(
      [barber("1", "Ana", { transfer: 50 }), barber("2", "Bea", { transfer: 0, shortfall: 20 })],
      totals,
      labels
    );
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Transfers, { header: 1 });
    expect(rows.slice(3)).toEqual([["Ana", "", "", 50], ["Total", "", "", 50]]);
  });
});

describe("buildReceiptWorkbook", () => {
  const rl: ReceiptLabels = {
    business: "NOURA",
    heading: "Receipt",
    period: "16–30 Nov",
    status: "Approved",
    draft: "Draft",
    field: (k) => `f:${k}`,
    ivaTreatment: "Pays IVA",
    line: (k) => k,
    card: { title: "Card", base: "Base", rate: "Rate", amount: "Fee" },
    sections: { servicesReceived: "Received", productCredit: "Products", vales: "Vales", total: "Total" },
    fmtDay: (d) => d,
    footer: ["bye"],
  };

  it("shows number, bank data, card base × rate and every deduction line by line", () => {
    const wb = buildReceiptWorkbook(
      {
        ...ZERO,
        serviceCount: 12,
        daysWorked: 5,
        cardBase: 100000,
        cardFee: 6500,
        servicesReceived: 7000,
        transfer: 50000,
        barberName: "Ana Mora",
        idNumber: "1-1111-1111",
        iban: "CR00",
        bankName: "BN",
        specialty: "Estilista",
        number: "NOURA-2026-11-2-001 v1",
        cardRate: 0.065,
        servicesReceivedItems: [
          { date: "2026-11-20", description: "Corte · Luis", amount: 5000 },
          { date: "2026-11-21", description: "Barba · Luis", amount: 2000 },
        ],
        productCreditItems: [],
        valeItems: [],
      },
      rl
    );
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: true });
    const find = (label: string) => rows.find((r) => r[0] === label);
    expect(find("f:number")?.[1]).toBe("NOURA-2026-11-2-001 v1");
    expect(find("f:bank")?.[1]).toBe("BN");
    expect(find("f:services")?.[1]).toBe(12);
    expect(find("Base")?.[1]).toBe(100000);
    expect(find("Rate")?.[1]).toBe("6.5%");
    expect(rows.some((r) => r[0] === "Received")).toBe(true);
    expect(rows.filter((r) => r[1] === "Corte · Luis" || r[1] === "Barba · Luis")).toHaveLength(2);
    expect(rows.find((r) => r[0] === "Total")?.[2]).toBe(7000);
    expect(rows.some((r) => r[0] === "Products" || r[0] === "Vales")).toBe(false); // empty sections omitted
    expect(rows.at(-1)?.[0]).toBe("bye");
  });

  it("shows the draft label while there is no number", () => {
    const wb = buildReceiptWorkbook(
      { ...ZERO, barberName: "X", idNumber: null, iban: null, bankName: null, specialty: null, number: null, cardRate: null, servicesReceivedItems: [], productCreditItems: [], valeItems: [] },
      rl
    );
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(rows.find((r) => r[0] === "f:number")?.[1]).toBe("Draft");
    expect(rows.find((r) => r[0] === "Rate")?.[1]).toBe("—");
  });
});
