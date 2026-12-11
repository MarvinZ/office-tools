import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { requireBarbersPage } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { listProducts } from "@/services/barbers/products";
import StockChangeForm from "./_components/stock-change-form";
import MinStockCell from "./_components/min-stock-cell";
import { listInventory, listMovements } from "@/services/barbers/inventory";
import { listLocations } from "@/services/barbers/locations";
import { userNames } from "@/services/barbers/audit";

export const dynamic = "force-dynamic";

/**
 * Stock per product and location (NOURA inventory, Dec 2026): what's on hand,
 * what's at or below its minimum, and the latest movements (imports, sales,
 * returned sales).
 */
export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ location?: string }> }) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/inventory"]);
  const tenant = me.tenant;
  const canEdit = me.role === "admin";
  const t = await getTranslations("barbers.inventory");
  const format = await getFormatter();
  const { location } = await searchParams;
  const locations = (await listLocations(tenant.id)).filter((l) => l.status === "active");
  const locationId = locations.some((l) => l.id === location) ? location! : null;
  const [stock, movements, catalog] = await Promise.all([listInventory(tenant.id, locationId), listMovements(tenant.id, { limit: 50 }), canEdit ? listProducts(tenant.id) : []]);
  const names = await userNames([...new Set(movements.map((m) => m.createdBy))]);
  const low = stock.filter((s) => s.low).length;
  const qty = (n: number) => format.number(n, { maximumFractionDigits: 3 });
  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${active ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-200 dark:border-zinc-700"}`;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Link href={`/barbers/inventory/count${locationId ? `?location=${locationId}` : ""}`} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
              {t("count.link")}
            </Link>
          )}
          <a href={`/barbers/inventory/export${locationId ? `?location=${locationId}` : ""}`} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
            {t("export.link")}
          </a>
          <Link href="/barbers/product-import" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
            {t("importLink")}
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/barbers/inventory" className={pill(!locationId)}>{t("allLocations")}</Link>
        {locations.map((l) => (
          <Link key={l.id} href={`/barbers/inventory?location=${l.id}`} className={pill(locationId === l.id)}>{l.name}</Link>
        ))}
      </div>

      {canEdit && (
        <StockChangeForm
          products={catalog.filter((p) => p.status === "active").map((p) => ({ id: p.id, name: p.name, sku: p.sku }))}
          locations={locations.map((l) => ({ id: l.id, name: l.name }))}
          defaultLocationId={locationId}
        />
      )}

      {low > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          {t("lowCount", { count: low })}
        </p>
      )}

      {stock.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                <th className={th}>{t("product")}</th>
                <th className={th}>{t("sku")}</th>
                <th className={th}>{t("category")}</th>
                <th className={th}>{t("location")}</th>
                <th className={`${th} text-right`}>{t("quantity")}</th>
                <th className={`${th} text-right`}>{t("minStock")}</th>
              </tr>
            </thead>
            <tbody>
              {stock.map((s) => (
                <tr key={`${s.productId}:${s.locationId}`} className={`border-b border-zinc-100 last:border-0 dark:border-zinc-800 ${s.low ? "bg-amber-50/60 dark:bg-amber-950/20" : ""}`}>
                  <td className="px-3 py-2 text-black dark:text-white">
                    <Link href={`/barbers/inventory/product/${s.productId}?location=${s.locationId}`} className="hover:underline" title={t("kardex.open")}>
                      {s.name}
                    </Link>
                    {s.status !== "active" && <span className="ml-2 text-xs text-zinc-400">{t("inactive")}</span>}
                  </td>
                  <td className="px-3 py-2 text-zinc-500">{s.sku ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">{s.category ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{s.locationName}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${s.low ? "font-semibold text-amber-800 dark:text-amber-300" : "text-black dark:text-white"}`}>
                    {qty(s.quantity)} {s.unit ?? ""}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-500">
                    {canEdit ? <MinStockCell productId={s.productId} locationId={s.locationId} value={s.minStock} /> : s.minStock == null ? "—" : qty(s.minStock)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-black dark:text-white">{t("movements")}</h2>
        {movements.length === 0 ? (
          <p className="text-sm text-zinc-500">{t("noMovements")}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
                  <th className={th}>{t("when")}</th>
                  <th className={th}>{t("product")}</th>
                  <th className={th}>{t("location")}</th>
                  <th className={th}>{t("kind")}</th>
                  <th className={`${th} text-right`}>{t("quantity")}</th>
                  <th className={th}>{t("note")}</th>
                  <th className={th}>{t("who")}</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => {
                  const q = Number(m.quantity);
                  return (
                    <tr key={m.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                      <td className="whitespace-nowrap px-3 py-2 text-zinc-500">{format.dateTime(m.createdAt, { dateStyle: "short", timeStyle: "short" })}</td>
                      <td className="px-3 py-2 text-black dark:text-white">{m.productName}</td>
                      <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{m.locationName}</td>
                      <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{t.has(`kinds.${m.kind}`) ? t(`kinds.${m.kind}`) : m.kind}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${q < 0 ? "text-red-700 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>
                        {q > 0 ? "+" : ""}
                        {qty(q)}
                      </td>
                      <td className="px-3 py-2 text-xs text-zinc-500">{m.note ? m.note.split(" · ").map((part) => (t.has(`reasons.${part}`) ? t(`reasons.${part}`) : part)).join(" · ") : ""}</td>
                      <td className="px-3 py-2 text-zinc-500">{names.get(m.createdBy) ?? m.createdBy}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-zinc-500">{t("countHint")}</p>
      </section>
    </div>
  );
}
