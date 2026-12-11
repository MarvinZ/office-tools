import { describe, expect, it } from "vitest";
import { heldOrderLabel, parseHeldCart } from "./held-orders";

describe("held orders", () => {
  it("keeps only lines with an id and fills defaults", () => {
    const cart = parseHeldCart({
      barberId: "b1",
      customerName: "Ana",
      services: [{ serviceId: "s1", priceCharged: "8000" }, { serviceId: "" }],
      products: [{ productId: "p1", quantity: "2" }],
      tip: 500,
    });
    expect(cart).toEqual({
      barberId: "b1",
      clientId: null,
      customerName: "Ana",
      appointmentId: null,
      services: [{ serviceId: "s1", priceCharged: "8000" }],
      products: [{ productId: "p1", quantity: "2", earner: "ticket" }],
      discountReason: "",
      tip: "",
    });
  });

  it("refuses an empty cart or garbage", () => {
    expect(parseHeldCart({ barberId: "b1", services: [], products: [] })).toBeNull();
    expect(parseHeldCart("x")).toBeNull();
    expect(parseHeldCart(null)).toBeNull();
  });

  it("labels by customer, else by the first item", () => {
    const names = { service: (id: string) => ({ s1: "Corte" })[id], product: (id: string) => ({ p1: "Cera" })[id] };
    const base = parseHeldCart({ services: [{ serviceId: "s1" }] })!;
    expect(heldOrderLabel({ ...base, customerName: " Luis " }, names)).toBe("Luis");
    expect(heldOrderLabel(base, names)).toBe("Corte");
    expect(heldOrderLabel({ ...base, services: [], products: [{ productId: "p1", quantity: "1", earner: "ticket" }] }, names)).toBe("Cera");
  });
});
