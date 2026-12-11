import { describe, expect, it } from "vitest";
import { buildTicketReceipt, receiptNumber, receiptText } from "./ticket-receipt";

describe("ticket receipt (master spec §11)", () => {
  const r = buildTicketReceipt({
    services: [
      { name: "Corte", priceCharged: 9000, listPrice: 10000, status: "active" },
      { name: "Barba", priceCharged: 5000, listPrice: 5000, status: "active" },
      { name: "Anulado", priceCharged: 3000, listPrice: null, status: "voided" },
    ],
    products: [{ name: "Cera", quantity: 2, unitPrice: 5000, ivaAmount: 1300, total: 11300 }],
    payments: [{ method: "Efectivo", amount: 15000 }, { method: "Tarjeta", amount: 10300 }],
    tips: [1000],
  });

  it("leaves voided services out and adds up what was charged", () => {
    expect(r.lines.map((l) => l.name)).toEqual(["Corte", "Barba", "Cera"]);
    expect(r.total).toBe(25300);
    expect(r.discount).toBe(1000);
    expect(r.productIva).toBe(1300);
    expect(r.tip).toBe(1000);
  });

  it("numbers and text", () => {
    expect(receiptNumber(123)).toBe("T-000123");
    const text = receiptText(r, { business: "NOURA", number: "T-000123", date: "11/12/2026", fmt: (n) => `₡${n}`, totalLabel: "Total" });
    expect(text.split("\n")).toEqual(["NOURA · T-000123 · 11/12/2026", "Corte: ₡9000", "Barba: ₡5000", "2 × Cera: ₡11300", "Total: ₡25300"]);
  });
});
