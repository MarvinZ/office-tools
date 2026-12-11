import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireBarbersPage } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { listInventory } from "@/services/barbers/inventory";
import { listProducts } from "@/services/barbers/products";
import { listLocations } from "@/services/barbers/locations";
import CountForm from "./count-form";

export const dynamic = "force-dynamic";

/** Physical count (master spec §10): type what's on the shelf, review the differences, confirm (admins). */
export default async function PhysicalCountPage({ searchParams }: { searchParams: Promise<{ location?: string }> }) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/inventory"]);
  if (me.role !== "admin") redirect("/barbers/inventory");
  const t = await getTranslations("barbers.inventory");
  const { location } = await searchParams;
  const locations = (await listLocations(me.tenant.id)).filter((l) => l.status === "active");
  const locationId = locations.find((l) => l.id === location)?.id ?? locations[0]?.id ?? null;
  const [stock, catalog] = locationId ? await Promise.all([listInventory(me.tenant.id, locationId), listProducts(me.tenant.id)]) : [[], []];
  const onHand = new Map(stock.map((s) => [s.productId, s.quantity]));
  const rows = catalog
    .filter((p) => p.status === "active")
    .map((p) => ({ productId: p.id, name: p.name, sku: p.sku, category: p.category, unit: p.unit, system: onHand.get(p.id) ?? 0 }))
    .sort((a, b) => (a.category ?? "").localeCompare(b.category ?? "") || a.name.localeCompare(b.name));
  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${active ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-zinc-200 dark:border-zinc-700"}`;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10">
      <div>
        <Link href="/barbers/inventory" className="text-sm text-zinc-500 hover:text-black dark:hover:text-white">← {t("title")}</Link>
        <h1 className="mt-1 text-2xl font-semibold text-black dark:text-white">{t("count.title")}</h1>
        <p className="mt-1 text-sm text-zinc-500">{t("count.subtitle")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {locations.map((l) => (
          <Link key={l.id} href={`/barbers/inventory/count?location=${l.id}`} className={pill(locationId === l.id)}>{l.name}</Link>
        ))}
      </div>
      {locationId && <CountForm key={locationId} locationId={locationId} rows={rows} />}
    </div>
  );
}
