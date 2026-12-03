import * as XLSX from "xlsx";
import { getTranslations } from "next-intl/server";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { canUseLocation, getMyBarbersRole } from "@/services/barbers/roles";
import { listLocations } from "@/services/barbers/locations";
import { getDayClosing } from "@/services/barbers/closings-report";
import { canAny, PAGE_AREAS } from "@/lib/barbers/permissions";
import { fmtDay, isDateString } from "@/lib/barbers/dates";
import { consolidatedRows } from "@/lib/barbers/shift-report";

export const dynamic = "force-dynamic";

const MONEY = "#,##0.00";

/** GET ?date&locationId → the daily consolidated closing as .xlsx (concepts × shifts + total). */
export async function GET(request: Request) {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !canAny(me.role, PAGE_AREAS["/barbers/register"])) return new Response("Forbidden", { status: 403 });
  const tenant = await getCurrentTenant();
  if (!tenant || tenant.id !== me.tenant.id) return new Response("Unauthorized", { status: 401 });
  if (!(await getAvailableTools(tenant)).includes("barbers")) return new Response("Forbidden", { status: 403 });

  const params = new URL(request.url).searchParams;
  const date = params.get("date");
  const locationId = params.get("locationId") ?? "";
  if (!isDateString(date)) return new Response("Invalid date", { status: 400 });
  const location = (await listLocations(tenant.id)).find((l) => l.id === locationId);
  if (!location || !canUseLocation(me, location.id)) return new Response("Not found", { status: 404 });

  const [t, shifts] = await Promise.all([getTranslations("barbers.shiftReport"), getDayClosing(tenant.id, location.id, date!)]);
  const rows = consolidatedRows(shifts);
  const aoa: (string | number | null)[][] = [
    [`${tenant.name} · ${location.name}`],
    [t("dayTitle", { date: fmtDay(date!) })],
    [],
    [t("conceptHeader"), ...shifts.map((s) => `${t("shiftN", { n: s.shiftNumber })} · ${s.cashierName}`), t("dayTotal")],
    ...rows.map((r) => [t(`concept.${r.key}`), ...r.values, r.total]),
    [],
    [t("voidedCount"), ...shifts.map((s) => s.voidedCount), shifts.reduce((n, s) => n + s.voidedCount, 0)],
    [t("handedTo"), ...shifts.map((s) => (s.handedTo ? t(`handedToOption.${s.handedTo}`) : "")), ""],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = 4; r < 4 + rows.length; r++) {
    for (let c = 1; c <= shifts.length + 1; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === "number") cell.z = MONEY;
    }
  }
  ws["!cols"] = [{ wch: 34 }, ...shifts.map(() => ({ wch: 22 })), { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t("sheetDay"));
  const bytes = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cierre-dia-${date}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
