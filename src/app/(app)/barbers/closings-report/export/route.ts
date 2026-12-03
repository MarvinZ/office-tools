import * as XLSX from "xlsx";
import { getTranslations } from "next-intl/server";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { getClosingsReport } from "@/services/barbers/closings-report";
import { canAny, PAGE_AREAS } from "@/lib/barbers/permissions";
import { fmtDay, todayBusinessDate } from "@/lib/barbers/dates";
import { parseReportFilters, SHIFT_CONCEPTS } from "@/lib/barbers/shift-report";

export const dynamic = "force-dynamic";

const MONEY = "#,##0.00";

function money(ws: XLSX.WorkSheet, fromRow: number, fromCol: number) {
  const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
  for (let r = fromRow; r <= range.e.r; r++) {
    for (let c = fromCol; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === "number") cell.z = MONEY;
    }
  }
}

/** GET (same query as the page) → the closings report as .xlsx: shifts, per cashier, warnings. */
export async function GET(request: Request) {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !canAny(me.role, PAGE_AREAS["/barbers/closings-report"])) return new Response("Forbidden", { status: 403 });
  const tenant = await getCurrentTenant();
  if (!tenant || tenant.id !== me.tenant.id) return new Response("Unauthorized", { status: 401 });
  if (!(await getAvailableTools(tenant)).includes("barbers")) return new Response("Forbidden", { status: 403 });

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const f = parseReportFilters(params, todayBusinessDate());
  const [t, report] = await Promise.all([getTranslations("barbers.shiftReport"), getClosingsReport(me, f)]);
  const locationName = new Map(report.locations.map((l) => [l.id, l.name]));

  const head = [t("date"), t("location"), t("shift"), t("cashier"), t("status"), ...SHIFT_CONCEPTS.map((k) => t(`concept.${k}`)), t("voidedCount"), t("handedTo")];
  const shiftsWs = XLSX.utils.aoa_to_sheet([
    [`${tenant.name} · ${t("reportTitle")} · ${fmtDay(f.from)} – ${fmtDay(f.to)}`],
    [],
    head,
    ...report.shifts.map((s) => [
      s.businessDate,
      s.locationName,
      s.shiftNumber,
      s.cashierName,
      s.status === "open" ? t("open") : t("closed"),
      ...SHIFT_CONCEPTS.map((k) => s[k]),
      s.voidedCount,
      s.handedTo ? t(`handedToOption.${s.handedTo}`) : "",
    ]),
    [t("total"), "", "", "", "", ...SHIFT_CONCEPTS.map((k) => report.totals[k]), report.totals.voidedCount, ""],
  ]);
  money(shiftsWs, 3, 5);
  shiftsWs["!cols"] = [{ wch: 12 }, { wch: 16 }, { wch: 7 }, { wch: 18 }, { wch: 10 }, ...SHIFT_CONCEPTS.map(() => ({ wch: 16 }))];

  const cashierWs = XLSX.utils.aoa_to_sheet([
    [t("cashier"), t("shifts"), ...SHIFT_CONCEPTS.map((k) => t(`concept.${k}`))],
    ...report.byCashier.map((c) => [c.cashierName, c.shifts, ...SHIFT_CONCEPTS.map((k) => c[k])]),
    [],
    [t("availableForDeposit"), "", report.availableForDeposit],
  ]);
  money(cashierWs, 1, 2);
  cashierWs["!cols"] = [{ wch: 22 }, { wch: 8 }, ...SHIFT_CONCEPTS.map(() => ({ wch: 16 }))];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, shiftsWs, t("sheetShifts"));
  XLSX.utils.book_append_sheet(wb, cashierWs, t("sheetCashiers"));
  if (report.warnings.length > 0) {
    const warnWs = XLSX.utils.aoa_to_sheet(
      report.warnings.map((w) => [
        w.kind === "missing"
          ? t("warningMissing", { date: fmtDay(w.date), location: locationName.get(w.locationId) ?? "" })
          : t("warningOpen", { date: fmtDay(w.date), location: locationName.get(w.locationId) ?? "", n: w.shiftNumber, name: w.cashierName }),
      ])
    );
    warnWs["!cols"] = [{ wch: 80 }];
    XLSX.utils.book_append_sheet(wb, warnWs, t("sheetWarnings"));
  }
  const bytes = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cierres-${f.from}-${f.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
