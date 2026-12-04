import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireBarbersPage, canUseLocation } from "@/services/barbers/roles";
import { PAGE_AREAS } from "@/lib/barbers/permissions";
import { listLocations } from "@/services/barbers/locations";
import { getAgendaDay, listAppointmentsBetween } from "@/services/barbers/agenda";
import { listBarbersAtLocation } from "@/services/barbers/barbers";
import { isDateString, todayBusinessDate } from "@/lib/barbers/dates";
import { addDays, weekdayOf } from "@/lib/barbers/panel";
import { fmtMinute, OCCUPYING, type AppointmentStatus } from "@/lib/barbers/agenda";
import LocationGate from "../_components/location-gate";
import AgendaToolbar from "./_components/agenda-toolbar";
import AgendaDayView from "./_components/agenda-day";
import { STATUS_STYLE } from "./_components/status-style";

export const dynamic = "force-dynamic";

type View = "day" | "week" | "month";

/**
 * The agenda (NOURA Agenda v0.2): a day view with one column per
 * collaborator, plus week and month overviews. Charging an appointment goes
 * through Vender, so the register, inventory and settlements see it as any sale.
 */
export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ locationId?: string; date?: string; view?: string; barber?: string; cancelled?: string }>;
}) {
  const me = await requireBarbersPage(PAGE_AREAS["/barbers/agenda"]);
  const params = await searchParams;
  const t = await getTranslations("barbers.agenda");
  const locations = (await listLocations(me.tenant.id)).filter((l) => l.status === "active" && canUseLocation(me, l.id));
  const location = params.locationId
    ? (locations.find((l) => l.id === params.locationId) ?? null)
    : me.locationIds !== null && locations.length === 1
      ? locations[0]
      : null;

  if (!location) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("chooseLocation")}</p>
        </div>
        <LocationGate locations={locations} />
      </div>
    );
  }

  const today = todayBusinessDate();
  const date = isDateString(params.date) ? params.date : today;
  const view: View = params.view === "week" || params.view === "month" ? params.view : "day";
  const showCancelled = params.cancelled === "1";
  const people = await listBarbersAtLocation(me.tenant.id, location.id);
  const barberFilter = people.some((p) => p.id === params.barber) ? params.barber! : null;
  const href = (over: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const all = { locationId: location.id, date, view, barber: barberFilter, cancelled: showCancelled ? "1" : null, ...over };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
    return `/barbers/agenda?${q}`;
  };
  const visible = (status: string) => showCancelled || OCCUPYING.includes(status as AppointmentStatus);

  // Navigation: previous / next by the view's step.
  const monthStart = `${date.slice(0, 7)}-01`;
  const shiftMonth = (n: number) => {
    const [y, m] = date.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return d.toISOString().slice(0, 10);
  };
  const prev = view === "day" ? addDays(date, -1) : view === "week" ? addDays(date, -7) : shiftMonth(-1);
  const next = view === "day" ? addDays(date, 1) : view === "week" ? addDays(date, 7) : shiftMonth(1);

  let body: React.ReactNode;
  if (view === "day") {
    const day = await getAgendaDay(me.tenant.id, location.id, date);
    const columns = day.columns
      .filter((c) => !barberFilter || c.barberId === barberFilter)
      .map((c) => ({ ...c, appointments: c.appointments.filter((a) => visible(a.status)) }));
    body = <AgendaDayView day={{ ...day, columns }} today={today} role={me.role} />;
  } else {
    const from = view === "week" ? addDays(date, -((weekdayOf(date) + 6) % 7)) : addDays(monthStart, -((weekdayOf(monthStart) + 6) % 7));
    const lastOfMonth = addDays(shiftMonth(1), -1);
    const to = view === "week" ? addDays(from, 6) : addDays(lastOfMonth, (7 - ((weekdayOf(lastOfMonth) + 6) % 7) - 1) % 7);
    const appts = (await listAppointmentsBetween(me.tenant.id, location.id, from, to)).filter((a) => visible(a.status) && (!barberFilter || a.barberId === barberFilter));
    const names = new Map(people.map((p) => [p.id, p.firstName]));
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    const weekdayNames = t.raw("weekdaysShort") as string[]; // Monday first
    body =
      view === "week" ? (
        <div className="grid gap-2 md:grid-cols-7">
          {days.map((d, i) => {
            const list = appts.filter((a) => a.businessDate === d);
            return (
              <div key={d} className={`flex min-h-40 flex-col gap-1 rounded-xl border p-2 ${d === today ? "border-black dark:border-white" : "border-zinc-200 dark:border-zinc-800"}`}>
                <Link href={href({ view: "day", date: d })} className="text-xs font-semibold text-black hover:underline dark:text-white">
                  {weekdayNames[i]} {Number(d.slice(8))}
                </Link>
                {list.length === 0 && <span className="text-xs text-zinc-400">—</span>}
                {list.map((a) => (
                  <Link key={a.id} href={href({ view: "day", date: d })} className={`rounded-md border px-1.5 py-1 text-[11px] leading-tight ${STATUS_STYLE[a.status]}`}>
                    <span className="font-medium tabular-nums">{fmtMinute(a.startMinute)}</span> {a.customerName}
                    <span className="block opacity-70">{names.get(a.barberId) ?? ""}</span>
                  </Link>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className="grid min-w-[640px] grid-cols-7 gap-1">
            {weekdayNames.map((w) => (
              <span key={w} className="px-1 text-xs font-semibold uppercase text-zinc-500">{w}</span>
            ))}
            {days.map((d) => {
              const list = appts.filter((a) => a.businessDate === d);
              const inMonth = d.slice(0, 7) === date.slice(0, 7);
              return (
                <Link
                  key={d}
                  href={href({ view: "day", date: d })}
                  className={`flex h-24 flex-col gap-1 rounded-lg border p-1.5 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-900 ${d === today ? "border-black dark:border-white" : "border-zinc-200 dark:border-zinc-800"} ${inMonth ? "" : "opacity-40"}`}
                >
                  <span className="font-semibold text-black dark:text-white">{Number(d.slice(8))}</span>
                  {list.length > 0 && <span className="rounded bg-sky-100 px-1 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">{t("appointmentsCount", { count: list.length })}</span>}
                  {list.slice(0, 2).map((a) => (
                    <span key={a.id} className="truncate text-[11px] text-zinc-500">
                      {fmtMinute(a.startMinute)} {a.customerName}
                    </span>
                  ))}
                </Link>
              );
            })}
          </div>
        </div>
      );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
        </div>
        <LocationGate locations={locations} current={location} compact />
      </div>
      <AgendaToolbar
        view={view}
        date={date}
        today={today}
        links={{
          prev: href({ date: prev }),
          next: href({ date: next }),
          today: href({ date: today }),
          day: href({ view: "day" }),
          week: href({ view: "week" }),
          month: href({ view: "month" }),
          cancelled: href({ cancelled: showCancelled ? null : "1" }),
        }}
        showCancelled={showCancelled}
        people={people.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim() }))}
        barber={barberFilter}
        baseHref={href({ date: null, barber: null })}
      />
      {body}
    </div>
  );
}
