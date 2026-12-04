import { getTranslations } from "next-intl/server";
import { requireTenant } from "@/services/tenants";
import { listImports } from "@/services/barbers/bulk-imports";
import { listLocations } from "@/services/barbers/locations";
import { CLIENT_FIELDS } from "@/lib/barbers/client-import";
import ImportHistory from "../_components/import-history";
import ClientImportClient from "./_components/client-import-client";
import { revertClientImportAction } from "./actions";

export const dynamic = "force-dynamic";

/** Bulk client import from Excel/CSV (admins; NOURA "Módulo Clientes", Dec 2026). */
export default async function ClientImportPage() {
  const tenant = await requireTenant();
  const t = await getTranslations("barbers.clientImport");
  const [locations, history] = await Promise.all([listLocations(tenant.id), listImports(tenant.id, "clients")]);
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
        <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
      </div>
      <ClientImportClient
        fields={CLIENT_FIELDS.map((f) => ({ key: f.key, required: "required" in f && f.required }))}
        locations={locations.filter((l) => l.status === "active").map((l) => ({ id: l.id, name: l.name }))}
      />
      <ImportHistory
        items={history.map((h) => ({ ...h, locationName: h.locationId ? (locName.get(h.locationId) ?? null) : null }))}
        errorsHref="/barbers/client-import"
        revert={revertClientImportAction}
      />
    </div>
  );
}
