import Decimal from "decimal.js";

/**
 * The customer's receipt for one Vender ticket (master spec §11, Dec 2026).
 * Pure: takes the ticket's rows, returns what the receipt shows. Voided
 * services are left out (they weren't charged in the end).
 */

export type ReceiptServiceRow = { name: string; priceCharged: number; listPrice: number | null; status: string };
export type ReceiptProductRow = { name: string; quantity: number; unitPrice: number; ivaAmount: number; total: number };
export type ReceiptPaymentRow = { method: string; amount: number };

export type TicketReceiptLine = { kind: "service" | "product"; name: string; quantity: number; amount: number; discount: number };

export type TicketReceiptView = {
  lines: TicketReceiptLine[];
  discount: number; // Σ discounts on service lines
  productIva: number; // IVA included in the products
  total: number; // what the customer paid
  payments: ReceiptPaymentRow[];
  tip: number;
};

export function buildTicketReceipt(input: {
  services: ReceiptServiceRow[];
  products: ReceiptProductRow[];
  payments: ReceiptPaymentRow[];
  tips: number[];
}): TicketReceiptView {
  const services = input.services.filter((s) => s.status !== "voided");
  const lines: TicketReceiptLine[] = [
    ...services.map((s) => ({
      kind: "service" as const,
      name: s.name,
      quantity: 1,
      amount: s.priceCharged,
      discount: s.listPrice != null && s.listPrice > s.priceCharged ? new Decimal(s.listPrice).minus(s.priceCharged).toNumber() : 0,
    })),
    ...input.products.map((p) => ({ kind: "product" as const, name: p.name, quantity: p.quantity, amount: p.total, discount: 0 })),
  ];
  const sum = (xs: number[]) => xs.reduce((acc, x) => acc.plus(x), new Decimal(0)).toDecimalPlaces(2).toNumber();
  return {
    lines,
    discount: sum(lines.map((l) => l.discount)),
    productIva: sum(input.products.map((p) => p.ivaAmount)),
    total: sum(lines.map((l) => l.amount)),
    payments: input.payments,
    tip: sum(input.tips),
  };
}

/** "T-000123": the receipt number as printed. */
export function receiptNumber(n: number): string {
  return `T-${String(n).padStart(6, "0")}`;
}

/** Plain-text summary for WhatsApp / email bodies. */
export function receiptText(r: TicketReceiptView, o: { business: string; number: string; date: string; fmt: (n: number) => string; totalLabel: string }): string {
  const rows = r.lines.map((l) => `${l.quantity > 1 ? `${l.quantity} × ` : ""}${l.name}: ${o.fmt(l.amount)}`);
  return [`${o.business} · ${o.number} · ${o.date}`, ...rows, `${o.totalLabel}: ${o.fmt(r.total)}`].join("\n");
}
