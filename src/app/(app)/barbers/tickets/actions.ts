"use server";

import { getTranslations } from "next-intl/server";
import { requireBarbersAccess } from "@/services/barbers/roles";
import { auditBarbers } from "@/services/barbers/audit";
import { barbersAction } from "@/services/barbers/action";
import { getTicketReceipt, recordReceiptPrint } from "@/services/barbers/ticket-receipts";
import { getBranding } from "@/services/branding";
import { resend } from "@/lib/resend";
import { fmtColones } from "@/lib/barbers/currency";
import { receiptText } from "@/lib/barbers/ticket-receipt";
import { businessDateOf, fmtDay } from "@/lib/barbers/dates";
import { BarbersError } from "@/lib/barbers/errors";

/** Called right before the print dialog: the first print is the original, the rest are copies (audited). */
export async function recordReceiptPrintAction(ticketId: string) {
  return barbersAction(async () => {
    const { userId, tenant } = await requireBarbersAccess(["operate", "view"]);
    const before = await recordReceiptPrint(tenant.id, ticketId);
    await auditBarbers(tenant.id, userId, "ticketReceipt.printed", { entityId: ticketId, summary: { printNumber: before + 1 } });
    return { copy: before > 0 };
  });
}

/** Email the receipt to the client's address (Resend), audited. */
export async function emailReceiptAction(ticketId: string) {
  return barbersAction(async () => {
    const { userId, tenant } = await requireBarbersAccess(["operate", "view"]);
    const r = await getTicketReceipt(tenant.id, ticketId, userId);
    const email = r.client?.email?.trim();
    if (!email) throw new BarbersError("clientHasNoEmail");
    const [brand, t] = await Promise.all([getBranding(tenant.id), getTranslations("barbers.ticketReceipt")]);
    const business = brand.displayName ?? tenant.name;
    const text = receiptText(r, { business, number: r.number, date: fmtDay(businessDateOf(r.date)), fmt: fmtColones, totalLabel: t("total") });
    const from = process.env.RESEND_FROM ?? "OfficeTools <onboarding@resend.dev>";
    const { error } = await resend.emails.send({
      from,
      to: email,
      subject: t("emailSubject", { business, number: r.number }),
      html: `<pre style="font-family:inherit;font-size:14px">${escape(text)}</pre><p>${escape(t("emailThanks"))}</p>`,
    });
    if (error) throw new BarbersError("emailFailed");
    await auditBarbers(tenant.id, userId, "ticketReceipt.emailed", { entityId: ticketId, summary: { number: r.number } });
    return { email };
  });
}

function escape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
