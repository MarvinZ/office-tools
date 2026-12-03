import * as XLSX from "xlsx";
import { getTranslations } from "next-intl/server";
import { db } from "@/db";
import { barberReceiptSends } from "@/db/schema";
import { resend } from "@/lib/resend";
import { buildReceiptWorkbook } from "@/lib/barbers/settlement-document";
import { fortnightKey, type Fortnight } from "@/lib/barbers/settlement";
import { fmtColones } from "@/lib/barbers/currency";
import { BarbersError } from "@/lib/barbers/errors";
import type { TenantRow } from "@/services/tenants";
import { getReceipts } from "./receipts";
import { receiptFileName, receiptLabels } from "./receipt-labels";

/**
 * Email each professional their receipt as an .xlsx attachment, only once the
 * fortnight is closed AND approved (NOURA reconciliation §10.2). Every send
 * (or failure) is recorded in barber_receipt_sends. People without an email
 * are skipped and counted.
 */
export async function sendReceipts(tenant: TenantRow, userId: string, fortnight: Fortnight) {
  const view = await getReceipts(tenant.id, fortnight);
  if (view.status !== "approved" || !view.closing) throw new BarbersError("receiptsNotApproved");
  const t = await getTranslations("barbers.receipt");
  const period = fortnightKey(fortnight);
  const from = process.env.RESEND_FROM ?? "OfficeTools <onboarding@resend.dev>";

  let sent = 0;
  let failed = 0;
  let noEmail = 0;
  for (const r of view.receipts) {
    const email = r.email?.trim();
    if (!email) {
      noEmail++;
      continue;
    }
    const labels = await receiptLabels(tenant.name, fortnight, view.status, r);
    const bytes = XLSX.write(buildReceiptWorkbook(r, labels), { type: "buffer", bookType: "xlsx" }) as Buffer;
    const { error } = await resend.emails.send({
      from,
      to: email,
      subject: t("email.subject", { business: tenant.name, period: labels.period }),
      html: `<p>${escape(t("email.greeting", { name: r.barberName }))}</p>
<p>${escape(t("email.body", { period: labels.period, number: r.number ?? "" }))}</p>
<p><strong>${escape(t("email.transfer", { amount: fmtColones(r.transfer) }))}</strong></p>
${view.effective.settings.invoiceEmail ? `<p>${escape(t("email.invoiceTo", { email: view.effective.settings.invoiceEmail }))}</p>` : ""}
<p>${escape(tenant.name)}</p>`,
      attachments: [{ filename: receiptFileName(r, period), content: bytes }],
    });
    await db.insert(barberReceiptSends).values({
      id: crypto.randomUUID(),
      tenantId: tenant.id,
      period,
      version: view.closing.version,
      barberId: r.barberId,
      email,
      status: error ? "failed" : "sent",
      error: error ? String(error.message ?? error) : null,
      sentBy: userId,
    });
    if (error) failed++;
    else sent++;
  }
  return { sent, failed, noEmail };
}

function escape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
