import { describe, expect, it } from "vitest";
import { buildSalesReport } from "./sales-report";

describe("sales report (master spec §16)", () => {
  const r = buildSalesReport({
    services: [
      { date: "2026-12-01", barberName: "Ana", serviceName: "Corte", paymentMethodId: "cash", ticketId: null, price: 10000, discount: 0, status: "active" },
      { date: "2026-12-01", barberName: "Ana", serviceName: "Barba", paymentMethodId: "card", ticketId: "t1", price: 6000, discount: 1000, status: "active" },
      { date: "2026-12-02", barberName: "Beto", serviceName: "Corte", paymentMethodId: "card", ticketId: "t1", price: 4000, discount: 0, status: "voided" },
      { date: "2026-12-02", barberName: "Beto", serviceName: "Corte", paymentMethodId: "sinpe", ticketId: null, price: 9000, discount: 0, status: "courtesy" },
    ],
    products: [{ date: "2026-12-02", productName: "Cera", quantity: 2, total: 11300, paymentMethodId: "cash", ticketId: null }],
    // Split ticket t1: ₡10,000 paid (6,000 card + 4,000 cash); the ₡4,000 line was voided since → scaled to 6,000.
    payments: [{ ticketId: "t1", paymentMethodId: "card", amount: 6000 }, { ticketId: "t1", paymentMethodId: "cash", amount: 4000 }],
    vales: [{ date: "2026-12-01", personName: "Ana", amount: 5000, category: "vale" }, { date: "2026-12-02", personName: "Ana", amount: 2000, category: "vale" }],
  });

  it("only active services count; totals add up", () => {
    expect(r.totals).toEqual({ services: 16000, serviceCount: 2, products: 11300, productUnits: 2, total: 27300, discounts: 1000, vales: 7000 });
    expect(r.byDay).toEqual([
      { date: "2026-12-01", services: 16000, products: 0, total: 16000 },
      { date: "2026-12-02", services: 0, products: 11300, total: 11300 },
    ]);
  });

  it("per method follows the register (split tickets scaled after voids)", () => {
    const m = Object.fromEntries(r.byMethod.map((x) => [x.paymentMethodId, x.amount]));
    expect(m).toEqual({ cash: 10000 + 11300 + 2400, card: 3600 });
    expect(r.byMethod.reduce((n, x) => n + x.amount, 0)).toBe(r.totals.total);
  });

  it("per professional, service, product and vales", () => {
    expect(r.byProfessional).toEqual([{ name: "Ana", count: 2, amount: 16000, discounts: 1000 }]);
    expect(r.byService[0]).toEqual({ name: "Corte", count: 1, amount: 10000 });
    expect(r.byProduct).toEqual([{ name: "Cera", units: 2, amount: 11300 }]);
    expect(r.vales).toEqual([{ name: "Ana", count: 2, amount: 7000 }]);
  });
});
