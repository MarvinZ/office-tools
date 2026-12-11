import * as XLSX from "xlsx";
import { getTranslations } from "next-intl/server";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { canAny, PAGE_AREAS } from "@/lib/barbers/permissions";
import { getSalesReport } from "@/services/barbers/sales-report";
import { listLocations } from "@/services/barbers/locations";
import { parseSalesParams } from "../params";

export const dynamic = "force-dynamic";

/** GET (same query as the page) → the sales report as .xlsx, one sheet per section. */
export async function GET(request: Request) {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !canAny(me.role, PAGE_AREAS["/barbers/sales-report"])) return new Response("Forbidden", { status: 403 });
  const tenant = await getCurrentTenant();
  if (!tenant || tenant.id !== me.tenant.id) return new Response("Unauthorized", { status: 401 });
  if (!(await getAvailableTools(tenant)).includes("barbers")) return new Response("Forbidden", { status: 403 });

  const locations = (await listLocations(tenant.id)).filter((l) => l.status === "active");
  const f = parseSalesParams(Object.fromEntries(new URL(request.url).searchParams), locations.map((l) => l.id));
  const [t, r] = await Promise.all([getTranslations("barbers.salesReport"), getSalesReport(tenant.id, f)]);
  const where = f.locationId ? locations.find((l) => l.id === f.locationId)?.name : t("allLocations");
  const wb = XLSX.utils.book_new();
  const sheet = (name: string, head: string[], rows: (string | number)[][]) => {
    const ws = XLSX.utils.aoa_to_sheet([[`${tenant.name} · ${t("title")} · ${f.from} – ${f.to} · ${where}`], [], head, ...rows]);
    ws["!cols"] = head.map((_, i) => ({ wch: i === 0 ? 28 : 14 }));
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  };
  sheet(t("summary"), [t("concept"), t("amount")], [
    [t("total"), r.totals.total],
    [t("services"), r.totals.services],
    [t("serviceCount"), r.totals.serviceCount],
    [t("products"), r.totals.products],
    [t("units"), r.totals.productUnits],
    [t("discounts"), r.totals.discounts],
    [t("vales"), r.totals.vales],
  ]);
  sheet(t("byDay"), [t("date"), t("services"), t("products"), t("total")], r.byDay.map((d) => [d.date, d.services, d.products, d.total]));
  sheet(t("byMethod"), [t("method"), t("amount")], r.byMethod.map((m) => [m.paymentMethodId ? (r.methodNames[m.paymentMethodId] ?? "—") : "—", m.amount]));
  sheet(t("byProfessional"), [t("professional"), t("count"), t("amount"), t("discounts")], r.byProfessional.map((p) => [p.name, p.count, p.amount, p.discounts]));
  sheet(t("byService"), [t("service"), t("count"), t("amount")], r.byService.map((s) => [s.name, s.count, s.amount]));
  sheet(t("byProduct"), [t("product"), t("units"), t("amount")], r.byProduct.map((p) => [p.name, p.units, p.amount]));
  sheet(t("valesByPerson"), [t("person"), t("count"), t("amount")], r.vales.map((v) => [v.name, v.count, v.amount]));

  const bytes = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ventas-${f.from}-${f.to}.xlsx"`,
    },
  });
}
