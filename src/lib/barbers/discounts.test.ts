import { describe, expect, it } from "vitest";
import { changeDue, discountProblem, lineDiscount } from "./discounts";

describe("discounts (master spec §11)", () => {
  it("a line below the list price is a discount; at or above, or without a list price, it isn't", () => {
    expect(lineDiscount({ listPrice: 10000, priceCharged: 9000 })).toEqual({ amount: 1000, rate: 0.1 });
    expect(lineDiscount({ listPrice: 10000, priceCharged: 10000 })).toBeNull();
    expect(lineDiscount({ listPrice: 10000, priceCharged: 12000 })).toBeNull();
    expect(lineDiscount({ listPrice: null, priceCharged: 5000 })).toBeNull();
  });

  it("needs a reason; cashiers up to the limit, admins without one", () => {
    const lines = [{ listPrice: 10000, priceCharged: 8500 }];
    expect(discountProblem(lines, { reason: "", isAdmin: true, maxCashierRate: 0.1 })).toBe("discountReasonRequired");
    expect(discountProblem(lines, { reason: "Cliente frecuente", isAdmin: false, maxCashierRate: 0.1 })).toBe("discountOverLimit");
    expect(discountProblem(lines, { reason: "Cliente frecuente", isAdmin: false, maxCashierRate: 0.15 })).toBeNull();
    expect(discountProblem(lines, { reason: "Cliente frecuente", isAdmin: true, maxCashierRate: 0 })).toBeNull();
    expect(discountProblem([{ listPrice: 10000, priceCharged: 10000 }], { reason: null, isAdmin: false, maxCashierRate: 0 })).toBeNull();
  });

  it("change for cash payments", () => {
    expect(changeDue(20000, 13500)).toBe(6500);
    expect(changeDue(13500, 13500)).toBe(0);
    expect(changeDue(10000, 13500)).toBeNull();
  });
});
