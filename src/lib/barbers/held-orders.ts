/**
 * An order on hold in Vender: the cart as the form had it. Kept loose on
 * purpose (it's a draft): the ticket is validated and priced only when saved.
 */
export type HeldCart = {
  barberId: string;
  clientId: string | null;
  customerName: string;
  appointmentId: string | null;
  services: { serviceId: string; priceCharged: string }[];
  products: { productId: string; quantity: string; earner: string }[];
  discountReason: string;
  tip: string;
};

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

/** Cleans what the browser sent; null when there's nothing worth holding. */
export function parseHeldCart(raw: unknown): HeldCart | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 50) : []) as Record<string, unknown>[];
  const services = list(r.services)
    .map((s) => ({ serviceId: str(s?.serviceId, 64), priceCharged: str(s?.priceCharged, 20) }))
    .filter((s) => s.serviceId);
  const products = list(r.products)
    .map((p) => ({ productId: str(p?.productId, 64), quantity: str(p?.quantity, 10), earner: str(p?.earner, 64) || "ticket" }))
    .filter((p) => p.productId);
  if (services.length === 0 && products.length === 0) return null;
  return {
    barberId: str(r.barberId, 64),
    clientId: str(r.clientId, 64) || null,
    customerName: str(r.customerName),
    appointmentId: str(r.appointmentId, 64) || null,
    services,
    products,
    discountReason: str(r.discountReason, 500),
    tip: str(r.tip, 20),
  };
}

/** Shown in the list: the customer's name, else the first item. */
export function heldOrderLabel(cart: HeldCart, names: { service: (id: string) => string | undefined; product: (id: string) => string | undefined }): string {
  if (cart.customerName.trim()) return cart.customerName.trim();
  const first = cart.services[0] ? names.service(cart.services[0].serviceId) : names.product(cart.products[0]?.productId ?? "");
  return first ?? "—";
}
