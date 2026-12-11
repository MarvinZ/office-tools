import { notFound } from "next/navigation";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { getTicketReceipt } from "@/services/barbers/ticket-receipts";
import { getBranding } from "@/services/branding";
import { getBarberSettings } from "@/services/barbers/settings";
import { fmtColones } from "@/lib/barbers/currency";
import { businessDateOf, fmtDay } from "@/lib/barbers/dates";
import { receiptText } from "@/lib/barbers/ticket-receipt";
import { whatsappLink } from "@/lib/barbers/clients";
import { BarbersError } from "@/lib/barbers/errors";
import ReceiptActions from "./receipt-actions";

export const dynamic = "force-dynamic";

/** The customer's receipt for a Vender ticket. "Save as PDF" in the print dialog is the PDF. */
export default async function TicketReceiptPage({ params }: { params: Promise<{ ticketId: string }> }) {
  const { ticketId } = await params;
  const { userId, tenant } = await requireBarbersAccess(["operate", "view"]);
  const [t, brand, settings] = await Promise.all([getTranslations("barbers.ticketReceipt"), getBranding(tenant.id), getBarberSettings(tenant.id)]);
  const r = await getTicketReceipt(tenant.id, ticketId, userId).catch((e) => {
    if (e instanceof BarbersError) notFound();
    throw e;
  });
  const business = brand.displayName ?? tenant.name;
  const date = businessDateOf(r.date);
  const time = new Intl.DateTimeFormat("es-CR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Costa_Rica" }).format(r.date);
  const text = receiptText(r, { business, number: r.number, date: fmtDay(date), fmt: fmtColones, totalLabel: t("total") });
  const wa = whatsappLink(r.client?.phone ?? null, text);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/barbers" className="text-sm text-zinc-500 hover:text-black dark:hover:text-white">← {t("back")}</Link>
        <ReceiptActions ticketId={ticketId} whatsapp={wa} email={r.client?.email ?? null} />
      </div>

      <section className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-black dark:border-zinc-800 dark:bg-zinc-950 dark:text-white print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black">
        <header className="flex flex-col items-center gap-1 border-b border-dashed border-zinc-300 pb-3 text-center">
          {brand.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- tenant logo from Blob
            <img src={brand.logoUrl} alt={business} className="mb-1 h-12 max-w-40 object-contain" />
          )}
          <p className="text-base font-semibold">{business}</p>
          {r.locationName && <p className="text-xs text-zinc-500">{r.locationName}</p>}
          <p className="mt-1 font-mono text-sm font-semibold">{r.number}</p>
          <p className="text-xs text-zinc-500">{fmtDay(date)} · {time}</p>
          {r.printCount > 0 && <p className="mt-1 rounded border border-zinc-400 px-1.5 text-[11px] uppercase tracking-wide">{t("copy")}</p>}
        </header>

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 py-3 text-xs">
          {(r.client?.name ?? r.customerName) && (
            <>
              <dt className="text-zinc-500">{t("client")}</dt>
              <dd>{r.client?.name ?? r.customerName}</dd>
            </>
          )}
          {r.barberName && (
            <>
              <dt className="text-zinc-500">{t("attendedBy")}</dt>
              <dd>{r.barberName}</dd>
            </>
          )}
        </dl>

        <table className="w-full border-t border-dashed border-zinc-300">
          <tbody>
            {r.lines.map((l, i) => (
              <tr key={i} className="align-top">
                <td className="py-1.5">
                  {l.quantity > 1 ? `${l.quantity} × ` : ""}
                  {l.name}
                  {l.discount > 0 && <span className="block text-xs text-zinc-500">{t("discountLine", { amount: fmtColones(l.discount) })}</span>}
                </td>
                <td className="py-1.5 text-right tabular-nums">{fmtColones(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-2 flex flex-col gap-1 border-t border-dashed border-zinc-300 pt-2">
          {r.discount > 0 && (
            <div className="flex justify-between text-xs text-zinc-500">
              <span>{t("discountTotal")}</span>
              <span className="tabular-nums">−{fmtColones(r.discount)}</span>
            </div>
          )}
          {r.productIva > 0 && (
            <div className="flex justify-between text-xs text-zinc-500">
              <span>{t("ivaIncluded")}</span>
              <span className="tabular-nums">{fmtColones(r.productIva)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-semibold">
            <span>{t("total")}</span>
            <span className="tabular-nums">{fmtColones(r.total)}</span>
          </div>
          {r.payments.map((p, i) => (
            <div key={i} className="flex justify-between text-xs text-zinc-500">
              <span>{p.method}</span>
              <span className="tabular-nums">{fmtColones(p.amount)}</span>
            </div>
          ))}
          {r.tip > 0 && (
            <div className="flex justify-between text-xs text-zinc-500">
              <span>{t("tip")}</span>
              <span className="tabular-nums">{fmtColones(r.tip)}</span>
            </div>
          )}
        </div>

        <footer className="mt-4 border-t border-dashed border-zinc-300 pt-3 text-center text-xs text-zinc-500">
          <p>{t("thanks")}</p>
          <p className="mt-1">{t("notInvoice", { iva: Math.round(settings.ivaRate * 100) })}</p>
        </footer>
      </section>
    </div>
  );
}
