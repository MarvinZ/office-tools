import * as XLSX from "xlsx";
import { getTranslations } from "next-intl/server";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { can } from "@/lib/barbers/permissions";
import { getSettlementDocuments } from "@/services/barbers/settlements";
import { fortnightKey, parseFortnightKey } from "@/lib/barbers/settlement";
import { buildSettlementWorkbook } from "@/lib/barbers/settlement-document";
import { fmtDay } from "@/lib/barbers/dates";
import { closingStatus, parseVersion } from "../_lib/closing-status";
import { fmtColones } from "@/lib/barbers/currency";

export const dynamic = "force-dynamic";

/**
 * GET ?period=YYYY-MM-H → the fortnight's settlements as .xlsx (summary,
 * bank transfers, one sheet per barber). Route handlers don't pass through
 * the (app) layouts, so tenant and tool access are checked here.
 */
export async function GET(request: Request) {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !can(me.role, "view")) return new Response("Forbidden", { status: 403 });
  const tenant = await getCurrentTenant();
  if (!tenant) return new Response("Unauthorized", { status: 401 });
  if (!(await getAvailableTools(tenant)).includes("barbers")) {
    return new Response("Forbidden", { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const fortnight = parseFortnightKey(params.get("period"));
  if (!fortnight) return new Response("Invalid period", { status: 400 });
  const version = parseVersion(params.get("version"));

  const [t, { effective, closing, documents }] = await Promise.all([
    getTranslations("barbers"),
    getSettlementDocuments(tenant.id, fortnight, version),
  ]);

  const title = `${t("settlements.title")} · ${t(fortnight.half === 1 ? "settlements.firstHalf" : "settlements.secondHalf")} · ${fmtDay(fortnight.from)} – ${fmtDay(fortnight.to)}`;
  const status = closingStatus(t, closing);

  const workbook = buildSettlementWorkbook(documents, effective.totals, {
    summarySheet: t("settlementDoc.summarySheet"),
    transfersSheet: t("settlementDoc.transfersSheet"),
    title,
    status,
    summaryHeaders: [
      t("settlements.colBarber"), t("settlements.colServices"), t("settlements.colDays"),
      t("settlements.colIncome"), t("settlements.colAddition"), t("settlements.colCardFee"),
      t("settlements.colMaintenance"), t("settlements.colProductCredit"), t("settlements.colServicesReceived"),
      t("settlements.colVales"), t("settlements.colCarryOver"), t("settlements.colWarrantyClawback"),
      t("settlements.colNet"), t("settlements.colNetBillable"), t("settlements.colIva"), t("settlements.colInvoice"),
      t("settlements.colNonInvoiced"), t("settlements.colTips"), t("settlements.colTransfer"), t("settlements.colPendingBalance"),
    ],
    total: t("settlements.total"),
    transferHeaders: [
      t("settlements.colBarber"), t("paymentDetails.idNumber"), t("paymentDetails.iban"), t("settlementDoc.amount"),
    ],
    servicesLabel: t("settlements.colServices"),
    daysLabel: t("settlementDoc.daysWorked"),
    idNumberLabel: t("paymentDetails.idNumber"),
    ibanLabel: t("paymentDetails.iban"),
    line: (key) => t(`settlementDoc.line.${key}`),
    shortfall: (amount, toSalary) =>
      t(toSalary ? "settlements.shortfallToSalary" : "settlements.shortfall", { amount: fmtColones(amount) }),
    mixedSheet: t("settlementDoc.mixedSheet"),
    mixedHeaders: [
      t("settlements.colBarber"), t("settlements.colRate"), t("settlements.colServices"),
      t("settlements.colCharged"), t("settlements.colIncome"),
    ],
  });

  const body = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const fileName = `${t("settlementDoc.fileName")} ${fortnightKey(fortnight)}.xlsx`;
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="settlements-${fortnightKey(fortnight)}.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
