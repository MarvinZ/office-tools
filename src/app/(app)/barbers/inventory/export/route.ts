import * as XLSX from "xlsx";
import { getTranslations } from "next-intl/server";
import { getAvailableTools, getCurrentTenant } from "@/services/tenants";
import { getMyBarbersRole } from "@/services/barbers/roles";
import { canAny, PAGE_AREAS } from "@/lib/barbers/permissions";
import { listInventory, productMovements } from "@/services/barbers/inventory";
import { getProduct, listProducts } from "@/services/barbers/products";
import { listLocations } from "@/services/barbers/locations";
import { kardex } from "@/lib/barbers/inventory";
import { businessDateOf, todayBusinessDate } from "@/lib/barbers/dates";

export const dynamic = "force-dynamic";

/**
 * GET → inventory as .xlsx (master spec §10): stock per product and location
 * with cost and value (admins and the accountant only see this page), or,
 * with ?product=&location=&from=&to=, that product's history with the
 * running balance.
 */
export async function GET(request: Request) {
  const me = await getMyBarbersRole().catch(() => null);
  if (!me || !canAny(me.role, PAGE_AREAS["/barbers/inventory"])) return new Response("Forbidden", { status: 403 });
  const tenant = await getCurrentTenant();
  if (!tenant || tenant.id !== me.tenant.id) return new Response("Unauthorized", { status: 401 });
  if (!(await getAvailableTools(tenant)).includes("barbers")) return new Response("Forbidden", { status: 403 });

  const q = new URL(request.url).searchParams;
  const isDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const t = await getTranslations("barbers.inventory");
  const locations = await listLocations(tenant.id);
  const wb = XLSX.utils.book_new();
  let fileName = `inventario-${todayBusinessDate()}.xlsx`;

  const productId = q.get("product");
  if (productId) {
    const [product, locationId] = [await getProduct(tenant.id, productId), q.get("location")];
    const loc = locations.find((l) => l.id === locationId);
    if (!product || !loc) return new Response("Not found", { status: 404 });
    const from = isDate(q.get("from"));
    const to = isDate(q.get("to"));
    const k = kardex(await productMovements(tenant.id, productId, loc.id), { from, to, dateOf: (d) => businessDateOf(d) });
    const kind = (k: string) => (t.has(`kinds.${k}`) ? t(`kinds.${k}`) : k);
    const ws = XLSX.utils.aoa_to_sheet([
      [`${product.name} · ${loc.name}${from || to ? ` · ${from ?? "…"} – ${to ?? "…"}` : ""}`],
      [],
      [t("when"), t("kind"), t("note"), t("kardex.in"), t("kardex.out"), t("kardex.balance")],
      [t("kardex.opening"), "", "", "", "", k.opening],
      ...k.rows.map((r) => [businessDateOf(r.createdAt), kind(r.kind), r.note ?? "", r.quantity > 0 ? r.quantity : "", r.quantity < 0 ? -r.quantity : "", r.balance]),
    ]);
    ws["!cols"] = [{ wch: 12 }, { wch: 22 }, { wch: 30 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, "Kardex");
    fileName = `kardex-${(product.sku ?? product.name).replace(/[^\w-]+/g, "_")}.xlsx`;
  } else {
    const [stock, catalog] = await Promise.all([listInventory(tenant.id, q.get("location")), listProducts(tenant.id)]);
    const cost = new Map(catalog.map((p) => [p.id, p.cost != null ? Number(p.cost) : null]));
    const ws = XLSX.utils.aoa_to_sheet([
      [`${tenant.name} · ${t("title")} · ${todayBusinessDate()}`],
      [],
      [t("product"), t("sku"), t("category"), t("location"), t("quantity"), t("minStock"), t("export.cost"), t("export.value")],
      ...stock.map((s) => {
        const c = cost.get(s.productId) ?? null;
        return [s.name, s.sku ?? "", s.category ?? "", s.locationName, s.quantity, s.minStock ?? "", c ?? "", c != null ? Math.round(c * s.quantity * 100) / 100 : ""];
      }),
    ]);
    ws["!cols"] = [{ wch: 30 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, t("title").slice(0, 31));
  }

  const bytes = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
