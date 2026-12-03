import { and, eq, getTableColumns, gte, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { barberActivities, barberReceiptSends, barberVouchers, productSales, products } from "@/db/schema";
import { fortnightKey, type Fortnight } from "@/lib/barbers/settlement";
import { getSettlementDocuments, type SettlementDocumentRow, type SettlementView } from "./settlements";

/**
 * The individual settlement receipt ("comprobante individual de liquidación",
 * NOURA reconciliation §10, Dec 2026): the settlement figures plus a unique
 * number, a status, the professional's bank details and the itemized origin
 * of each deduction (services on credit one by one, products, vales).
 */

export type ReceiptStatus = "preliminary" | "corrected" | "closed" | "approved" | "superseded";

export type ReceiptItem = { date: string; description: string; amount: number };

export type Receipt = SettlementDocumentRow & {
  /** "NOURA-2026-11-2-003 v1" once closed; null while preliminary. */
  number: string | null;
  servicesReceivedItems: ReceiptItem[];
  productCreditItems: ReceiptItem[];
  valeItems: ReceiptItem[];
  /** Effective card fee rate (fee ÷ base); null when nothing was paid by card. */
  cardRate: number | null;
  lastSent: { email: string; status: string; sentAt: Date } | null;
};

export type ReceiptsView = SettlementView & { status: ReceiptStatus; receipts: Receipt[] };

const serviceOnCredit = alias(barberActivities, "service_on_credit");

export function receiptStatus(view: Pick<SettlementView, "closing" | "versions">): ReceiptStatus {
  const c = view.closing;
  if (!c) return view.versions.length > 0 ? "corrected" : "preliminary";
  if (c.reopenedAt) return "superseded";
  return c.approvedAt ? "approved" : "closed";
}

export async function getReceipts(tenantId: string, fortnight: Fortnight, version?: number): Promise<ReceiptsView> {
  const view = await getSettlementDocuments(tenantId, fortnight, version);
  const ids = view.documents.map((d) => d.barberId);
  const { from, to } = fortnight;
  const [vales, credit, sends] = ids.length
    ? await Promise.all([
        db
          .select(getTableColumns(barberVouchers))
          .from(barberVouchers)
          .leftJoin(serviceOnCredit, eq(serviceOnCredit.id, barberVouchers.activityId))
          .where(
            and(
              eq(barberVouchers.tenantId, tenantId),
              inArray(barberVouchers.barberId, ids),
              gte(barberVouchers.issuedDate, from),
              lte(barberVouchers.issuedDate, to),
              or(isNull(barberVouchers.activityId), ne(serviceOnCredit.status, "voided"))
            )
          ),
        db
          .select({ s: productSales, productName: products.name })
          .from(productSales)
          .leftJoin(products, eq(products.id, productSales.productId))
          .where(and(eq(productSales.tenantId, tenantId), inArray(productSales.barberId, ids), gte(productSales.saleDate, from), lte(productSales.saleDate, to))),
        db
          .select()
          .from(barberReceiptSends)
          .where(and(eq(barberReceiptSends.tenantId, tenantId), eq(barberReceiptSends.period, fortnightKey(fortnight)))),
      ])
    : [[], [], []];

  // Numbers follow the closing's rows in name order, so they're stable for a version.
  const order = [...view.documents].sort((a, b) => a.barberName.localeCompare(b.barberName)).map((d) => d.barberId);
  const closing = view.closing;
  const byDate = (a: ReceiptItem, b: ReceiptItem) => a.date.localeCompare(b.date);

  const receipts = view.documents.map((d): Receipt => {
    const mine = vales.filter((v) => v.barberId === d.barberId);
    const sent = sends.filter((s) => s.barberId === d.barberId).sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())[0];
    return {
      ...d,
      number: closing ? `NOURA-${fortnightKey(fortnight)}-${String(order.indexOf(d.barberId) + 1).padStart(3, "0")} v${closing.version}` : null,
      servicesReceivedItems: mine
        .filter((v) => v.category === "service_received")
        .map((v) => ({ date: v.issuedDate, description: v.note ?? "", amount: Number(v.amount) }))
        .sort(byDate),
      valeItems: mine
        .filter((v) => v.category !== "service_received")
        .map((v) => ({ date: v.issuedDate, description: v.note ?? "", amount: Number(v.amount) }))
        .sort(byDate),
      productCreditItems: credit
        .filter((c) => c.s.barberId === d.barberId)
        .map((c) => {
          const name = c.productName ?? c.s.description ?? "";
          return { date: c.s.saleDate, description: c.s.quantity > 1 ? `${name} × ${c.s.quantity}` : name, amount: Number(c.s.totalAmount) };
        })
        .sort(byDate),
      cardRate: d.cardBase > 0 ? Math.round((d.cardFee / d.cardBase) * 10000) / 10000 : null,
      lastSent: sent ? { email: sent.email, status: sent.status, sentAt: sent.sentAt } : null,
    };
  });
  return { ...view, status: receiptStatus(view), receipts };
}
