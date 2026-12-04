import { getTranslations } from "next-intl/server";
import { requireBarbersPage } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { listLocations } from "@/services/barbers/locations";
import { getAgendaSettings } from "@/services/barbers/agenda";
import { DEFAULT_HOURS } from "@/lib/barbers/agenda";
import LocationGate from "../../_components/location-gate";
import AgendaSettingsClient from "./_components/agenda-settings-client";

export const dynamic = "force-dynamic";

/** Agenda configuration (admins): opening hours, closures, schedules, authorized services, service times. */
export default async function AgendaSettingsPage({ searchParams }: { searchParams: Promise<{ locationId?: string }> }) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/agenda/settings"]);
  const { locationId } = await searchParams;
  const t = await getTranslations("barbers.agendaSettings");
  const locations = (await listLocations(me.tenant.id)).filter((l) => l.status === "active");
  const location = locations.find((l) => l.id === locationId) ?? (locations.length === 1 ? locations[0] : null);

  if (!location) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
        <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
        <LocationGate locations={locations} />
      </div>
    );
  }

  const s = await getAgendaSettings(me.tenant.id, location.id);
  const hours = [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
    const row = s.hours.find((h) => h.weekday === weekday);
    const fallback = DEFAULT_HOURS[weekday];
    return row
      ? { weekday, open: row.openMinute, close: row.closeMinute }
      : { weekday, open: fallback?.start ?? null, close: fallback?.end ?? null };
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
        </div>
        <LocationGate locations={locations} current={location} compact />
      </div>
      <AgendaSettingsClient
        locationId={location.id}
        hoursConfigured={s.hours.length > 0}
        hours={hours}
        closures={s.closures.map((c) => ({ id: c.id, dateFrom: c.dateFrom, dateTo: c.dateTo, open: c.openMinute, close: c.closeMinute, note: c.note }))}
        people={s.people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim() }))}
        schedules={s.schedules
          .filter((r) => r.locationId === location.id)
          .map((r) => ({ barberId: r.barberId, weekday: r.weekday, start: r.startMinute, end: r.endMinute, validFrom: r.validFrom, validTo: r.validTo }))}
        authorized={s.authorized.map((a) => ({ barberId: a.barberId, serviceId: a.serviceId }))}
        services={s.services}
      />
    </div>
  );
}
