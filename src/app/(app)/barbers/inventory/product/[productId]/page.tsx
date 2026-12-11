import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { requireBarbersPage } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { productMovements } from "@/services/barbers/inventory";
import { getProduct } from "@/services/barbers/products";
import { listLocations } from "@/services/barbers/locations";
import { userNames } from "@/services/barbers/audit";
import { kardex } from "@/lib/barbers/inventory";
import { businessDateOf } from "@/lib/barbers/dates";

export const dynamic = "force-dynamic";

/** One product's history at a location with the running balance ("kardex", master spec §10). */
export default async function ProductKardexPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<{ location?: string; from?: string; to?: string }>;
}) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/inventory"]);
  const [{ productId }, sp, t, format] = await Promise.all([params, searchParams, getTranslations("barbers.inventory"), getFormatter()]);
  const product = await getProduct(me.tenant.id, productId);
  if (!product) notFound();
  const locations = (await listLocations(me.tenant.id)).filter((l) => l.status === "active");
  const locationId = locations.find((l) => l.id === sp.location)?.id ?? locations[0]?.id;
  if (!locationId) notFound();
  const isDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const from = isDate(sp.from);
  const to = isDate(sp.to);
  const moves = await productMovements(me.tenant.id, productId, locationId);
  const k = kardex(moves, { from, to, dateOf: (d) => businessDateOf(d) });
  const names = await userNames([...new Set(k.rows.map((r) => r.createdBy))]);
  const qty = (n: number) => format.number(n, { maximumFractionDigits: 3 });
  const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${active ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-200 dark:border-zinc-700"}`;
  const query = (o: Record<string, string | null | undefined>) =>
    new URLSearchParams(Object.entries({ location: locationId, from, to, ...o }).filter(([, v]) => v) as [string, string][]).toString();
  const reason = (note: string | null) => (note ? note.split(" · ").map((p) => (t.has(`reasons.${p}`) ? t(`reasons.${p}`) : p)).join(" · ") : "");

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/barbers/inventory" className="text-sm text-zinc-500 hover:text-black dark:hover:text-white">← {t("title")}</Link>
          <h1 className="mt-1 text-2xl font-semibold text-black dark:text-white">{product.name}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("kardex.subtitle")}{product.sku ? ` · ${product.sku}` : ""}</p>
        </div>
        <a href={`/barbers/inventory/export?${query({ product: productId })}`} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900">
          {t("kardex.export")}
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {locations.map((l) => (
          <Link key={l.id} href={`?${query({ location: l.id })}`} className={pill(locationId === l.id)}>{l.name}</Link>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="location" value={locationId} />
        <label className="flex flex-col gap-1">
          <span className="text-xs text-zinc-500">{t("kardex.from")}</span>
          <input type="date" name="from" defaultValue={from ?? ""} className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-zinc-500">{t("kardex.to")}</span>
          <input type="date" name="to" defaultValue={to ?? ""} className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
        </label>
        <button className="rounded-lg border border-zinc-300 px-3 py-1.5 dark:border-zinc-700">{t("kardex.apply")}</button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
              <th className={th}>{t("when")}</th>
              <th className={th}>{t("kind")}</th>
              <th className={th}>{t("note")}</th>
              <th className={`${th} text-right`}>{t("kardex.in")}</th>
              <th className={`${th} text-right`}>{t("kardex.out")}</th>
              <th className={`${th} text-right`}>{t("kardex.balance")}</th>
              <th className={th}>{t("who")}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-zinc-100 bg-zinc-50/50 dark:border-zinc-800 dark:bg-zinc-900/40">
              <td className="px-3 py-2 text-zinc-500" colSpan={5}>{t("kardex.opening")}</td>
              <td className="px-3 py-2 text-right font-medium tabular-nums">{qty(k.opening)}</td>
              <td />
            </tr>
            {k.rows.map((r) => (
              <tr key={r.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                <td className="whitespace-nowrap px-3 py-2 text-zinc-500">{format.dateTime(r.createdAt, { dateStyle: "short", timeStyle: "short" })}</td>
                <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{t.has(`kinds.${r.kind}`) ? t(`kinds.${r.kind}`) : r.kind}</td>
                <td className="px-3 py-2 text-xs text-zinc-500">{reason(r.note)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-green-700 dark:text-green-400">{r.quantity > 0 ? qty(r.quantity) : ""}</td>
                <td className="px-3 py-2 text-right tabular-nums text-red-700 dark:text-red-400">{r.quantity < 0 ? qty(-r.quantity) : ""}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{qty(r.balance)} {product.unit ?? ""}</td>
                <td className="px-3 py-2 text-zinc-500">{names.get(r.createdBy) ?? r.createdBy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {k.rows.length === 0 && <p className="text-sm text-zinc-500">{t("noMovements")}</p>}
    </div>
  );
}
