"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { unwrap, type ActionResult } from "@/lib/barbers/errors";
import { fmtMinute, minutesOf } from "@/lib/barbers/agenda";
import type { AgendaService } from "@/services/barbers/agenda";
import {
  addClosureAction,
  deleteClosureAction,
  setAuthorizedServicesAction,
  setLocationHoursAction,
  setScheduleAction,
  setServiceTimesAction,
} from "../actions";

type Hours = { weekday: number; open: number | null; close: number | null };
type Closure = { id: string; dateFrom: string; dateTo: string; open: number | null; close: number | null; note: string | null };
type ScheduleRow = { barberId: string; weekday: number; start: number; end: number; validFrom: string | null; validTo: string | null };

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const input = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
const label = "flex flex-col gap-1 text-xs text-zinc-500";
const primary = "rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200";
const card = "flex flex-col gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800";

function useSaver() {
  const t = useTranslations("barbers.agendaSettings");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const save = (fn: () => Promise<ActionResult<unknown>>, after?: () => void) => {
    setMessage(null);
    startTransition(async () => {
      try {
        await unwrap(fn());
        setMessage({ ok: true, text: t("saved") });
        after?.();
        router.refresh();
      } catch (e) {
        setMessage({ ok: false, text: e instanceof Error ? e.message : t("errorGeneric") });
      }
    });
  };
  const note = message && <p className={`text-sm ${message.ok ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>{message.text}</p>;
  return { pending, save, note, fail: (text: string) => setMessage({ ok: false, text }) };
}

const toTime = (m: number | null) => (m == null ? "" : fmtMinute(m));

export default function AgendaSettingsClient(props: {
  locationId: string;
  hoursConfigured: boolean;
  hours: Hours[];
  closures: Closure[];
  people: { id: string; name: string }[];
  schedules: ScheduleRow[];
  authorized: { barberId: string; serviceId: string }[];
  services: AgendaService[];
}) {
  const [person, setPerson] = useState(props.people[0]?.id ?? "");
  const t = useTranslations("barbers.agendaSettings");
  return (
    <div className="flex flex-col gap-6">
      <HoursCard locationId={props.locationId} hours={props.hours} configured={props.hoursConfigured} />
      <ClosuresCard locationId={props.locationId} closures={props.closures} />
      <section className={card}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-black dark:text-white">{t("peopleTitle")}</h2>
            <p className="text-sm text-zinc-500">{t("peopleHint")}</p>
          </div>
          {props.people.length > 0 && (
            <select value={person} onChange={(e) => setPerson(e.target.value)} className={input}>
              {props.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
        {props.people.length === 0 ? (
          <p className="text-sm text-zinc-500">{t("noPeople")}</p>
        ) : (
          <PersonSettings
            key={person}
            locationId={props.locationId}
            barberId={person}
            schedules={props.schedules.filter((s) => s.barberId === person)}
            authorized={props.authorized.filter((a) => a.barberId === person).map((a) => a.serviceId)}
            services={props.services}
          />
        )}
      </section>
      <ServiceTimesCard locationId={props.locationId} services={props.services} />
    </div>
  );
}

function HoursCard({ locationId, hours, configured }: { locationId: string; hours: Hours[]; configured: boolean }) {
  const t = useTranslations("barbers.agendaSettings");
  const days = useTranslations("barbers.agenda").raw("weekdaysLong") as string[];
  const [rows, setRows] = useState(hours.map((h) => ({ weekday: h.weekday, closed: h.open == null, open: toTime(h.open ?? 540), close: toTime(h.close ?? 1140) })));
  const { pending, save, note, fail } = useSaver();

  function submit() {
    const out: Hours[] = [];
    for (const r of rows) {
      if (r.closed) out.push({ weekday: r.weekday, open: null, close: null });
      else {
        const open = minutesOf(r.open);
        const close = minutesOf(r.close);
        if (open == null || close == null || close <= open) return fail(t("invalidHours"));
        out.push({ weekday: r.weekday, open, close });
      }
    }
    save(() => setLocationHoursAction(locationId, out));
  }

  return (
    <section className={card}>
      <h2 className="text-base font-semibold text-black dark:text-white">{t("hoursTitle")}</h2>
      {!configured && <p className="text-xs text-zinc-500">{t("hoursDefault")}</p>}
      <div className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <div key={r.weekday} className="flex flex-wrap items-center gap-3">
            <span className="w-24 text-sm text-black dark:text-white">{days[i]}</span>
            <label className="flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-300">
              <input type="checkbox" checked={r.closed} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, closed: e.target.checked } : x)))} />
              {t("closed")}
            </label>
            {!r.closed && (
              <>
                <input type="time" step={900} value={r.open} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))} className={input} />
                <span className="text-zinc-400">–</span>
                <input type="time" step={900} value={r.close} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))} className={input} />
              </>
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={submit} className={primary}>
          {t("save")}
        </button>
        {note}
      </div>
    </section>
  );
}

function ClosuresCard({ locationId, closures }: { locationId: string; closures: Closure[] }) {
  const t = useTranslations("barbers.agendaSettings");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [closed, setClosed] = useState(true);
  const [open, setOpen] = useState("09:00");
  const [close, setClose] = useState("13:00");
  const [noteText, setNoteText] = useState("");
  const { pending, save, note, fail } = useSaver();

  function add() {
    if (!from) return fail(t("chooseDates"));
    const o = closed ? null : minutesOf(open);
    const c = closed ? null : minutesOf(close);
    if (!closed && (o == null || c == null || c <= o)) return fail(t("invalidHours"));
    save(() => addClosureAction({ locationId, dateFrom: from, dateTo: to || from, open: o, close: c, note: noteText || null }), () => {
      setFrom("");
      setTo("");
      setNoteText("");
    });
  }

  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-black dark:text-white">{t("closuresTitle")}</h2>
        <p className="text-sm text-zinc-500">{t("closuresHint")}</p>
      </div>
      {closures.length > 0 && (
        <ul className="flex flex-col divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
          {closures.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
              <span>
                <span className="tabular-nums">{c.dateFrom === c.dateTo ? c.dateFrom : `${c.dateFrom} → ${c.dateTo}`}</span>
                <span className="ml-2 text-zinc-500">{c.open == null || c.close == null ? t("closedAllDay") : `${fmtMinute(c.open)}–${fmtMinute(c.close)}`}</span>
                {c.note && <span className="ml-2 text-zinc-500">· {c.note}</span>}
              </span>
              <button type="button" disabled={pending} onClick={() => save(() => deleteClosureAction(locationId, c.id))} aria-label={t("delete")} className="text-zinc-400 hover:text-red-600">
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className={label}>
          {t("from")}
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
        </label>
        <label className={label}>
          {t("to")}
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={input} />
        </label>
        <label className="flex items-center gap-1.5 pb-2 text-sm text-zinc-600 dark:text-zinc-300">
          <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
          {t("closedAllDay")}
        </label>
        {!closed && (
          <>
            <label className={label}>
              {t("opens")}
              <input type="time" step={900} value={open} onChange={(e) => setOpen(e.target.value)} className={input} />
            </label>
            <label className={label}>
              {t("closes")}
              <input type="time" step={900} value={close} onChange={(e) => setClose(e.target.value)} className={input} />
            </label>
          </>
        )}
        <label className={label}>
          {t("note")}
          <input value={noteText} onChange={(e) => setNoteText(e.target.value)} className={input} />
        </label>
        <button type="button" disabled={pending} onClick={add} className={primary}>
          {t("add")}
        </button>
      </div>
      {note}
    </section>
  );
}

type EditRow = { weekday: number; start: string; end: string };

function ScheduleEditor({
  locationId,
  barberId,
  initial,
  validFrom,
  validTo,
  temporary,
  onRemoved,
}: {
  locationId: string;
  barberId: string;
  initial: ScheduleRow[];
  validFrom: string | null;
  validTo: string | null;
  temporary: boolean;
  onRemoved?: () => void;
}) {
  const t = useTranslations("barbers.agendaSettings");
  const days = useTranslations("barbers.agenda").raw("weekdaysLong") as string[];
  const [rows, setRows] = useState<EditRow[]>(initial.map((r) => ({ weekday: r.weekday, start: fmtMinute(r.start), end: fmtMinute(r.end) })));
  const [from, setFrom] = useState(validFrom ?? "");
  const [to, setTo] = useState(validTo ?? "");
  const { pending, save, note, fail } = useSaver();
  const isNew = temporary && validFrom == null;

  function submit(clear = false) {
    const out: { weekday: number; start: number; end: number }[] = [];
    if (!clear) {
      for (const r of rows) {
        const s = minutesOf(r.start);
        const e = minutesOf(r.end);
        if (s == null || e == null || e <= s) return fail(t("invalidHours"));
        out.push({ weekday: r.weekday, start: s, end: e });
      }
    }
    if (temporary && (!from || !to)) return fail(t("chooseDates"));
    save(
      async () => {
        // Dates changed on an existing temporary schedule: remove the old range first.
        if (temporary && validFrom && (validFrom !== from || validTo !== to)) {
          const r = await setScheduleAction({ barberId, locationId, rows: [], validFrom, validTo });
          if (!r.ok) return r;
        }
        return setScheduleAction({ barberId, locationId, rows: out, validFrom: temporary ? from : null, validTo: temporary ? to : null });
      },
      clear ? onRemoved : undefined
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
      {temporary && (
        <div className="flex flex-wrap items-end gap-3">
          <label className={label}>
            {t("from")}
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
          </label>
          <label className={label}>
            {t("to")}
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={input} />
          </label>
        </div>
      )}
      {rows.length === 0 && <p className="text-xs text-zinc-500">{temporary ? t("temporaryEmpty") : t("followsLocation")}</p>}
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select value={r.weekday} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)))} className={input}>
            {WEEKDAYS.map((d, k) => (
              <option key={d} value={d}>
                {days[k]}
              </option>
            ))}
          </select>
          <input type="time" step={900} value={r.start} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} className={input} />
          <span className="text-zinc-400">–</span>
          <input type="time" step={900} value={r.end} onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} className={input} />
          <button type="button" onClick={() => setRows((all) => all.filter((_, j) => j !== i))} aria-label={t("delete")} className="text-zinc-400 hover:text-red-600">
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            const last = rows.at(-1);
            const nextDay = last ? WEEKDAYS[(WEEKDAYS.indexOf(last.weekday) + 1) % 7] : 1;
            setRows((all) => [...all, { weekday: nextDay, start: last?.start ?? "09:00", end: last?.end ?? "18:00" }]);
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-xs dark:border-zinc-700"
        >
          <Plus size={14} /> {t("addRow")}
        </button>
        <button type="button" disabled={pending} onClick={() => submit()} className={primary}>
          {t("save")}
        </button>
        {temporary && !isNew && (
          <button type="button" disabled={pending} onClick={() => submit(true)} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:text-red-400">
            {t("removeTemporary")}
          </button>
        )}
        {note}
      </div>
    </div>
  );
}

function PersonSettings({
  locationId,
  barberId,
  schedules,
  authorized,
  services,
}: {
  locationId: string;
  barberId: string;
  schedules: ScheduleRow[];
  authorized: string[];
  services: AgendaService[];
}) {
  const t = useTranslations("barbers.agendaSettings");
  const permanent = schedules.filter((s) => s.validFrom == null && s.validTo == null);
  const ranges = [...new Map(schedules.filter((s) => s.validFrom != null || s.validTo != null).map((s) => [`${s.validFrom}|${s.validTo}`, s])).values()];
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<string[]>(authorized);
  const { pending, save, note } = useSaver();

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-black dark:text-white">{t("permanentSchedule")}</h3>
        <ScheduleEditor locationId={locationId} barberId={barberId} initial={permanent} validFrom={null} validTo={null} temporary={false} />
        <h3 className="text-sm font-semibold text-black dark:text-white">{t("temporarySchedules")}</h3>
        <p className="-mt-2 text-xs text-zinc-500">{t("temporaryHint")}</p>
        {ranges.map((r) => (
          <ScheduleEditor
            key={`${r.validFrom}|${r.validTo}`}
            locationId={locationId}
            barberId={barberId}
            initial={schedules.filter((s) => s.validFrom === r.validFrom && s.validTo === r.validTo)}
            validFrom={r.validFrom}
            validTo={r.validTo}
            temporary
          />
        ))}
        {adding ? (
          <ScheduleEditor locationId={locationId} barberId={barberId} initial={[]} validFrom={null} validTo={null} temporary onRemoved={() => setAdding(false)} />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex w-fit items-center gap-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm dark:border-zinc-700">
            <Plus size={14} /> {t("addTemporary")}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-black dark:text-white">{t("authorizedTitle")}</h3>
        <p className="text-xs text-zinc-500">{t("authorizedHint")}</p>
        {/* Grouped by category: a whole category is one click (Todos / Ninguno). */}
        <div className="flex max-h-96 flex-col gap-3 overflow-y-auto rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
          {groupByCategory(services, t("noCategory")).map(([category, list]) => {
            const ids = list.map((s) => s.id);
            const count = ids.filter((id) => chosen.includes(id)).length;
            return (
              <div key={category} className="flex flex-col gap-1">
                <div className="sticky top-0 flex items-center justify-between gap-2 bg-white py-1 dark:bg-zinc-950">
                  <span className="text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-300">
                    {category} · {count}/{ids.length}
                  </span>
                  <span className="flex gap-1">
                    <button type="button" onClick={() => setChosen((c) => [...new Set([...c, ...ids])])} className="rounded border border-zinc-200 px-2 py-0.5 text-xs dark:border-zinc-700">
                      {t("categoryAll")}
                    </button>
                    <button type="button" onClick={() => setChosen((c) => c.filter((x) => !ids.includes(x)))} className="rounded border border-zinc-200 px-2 py-0.5 text-xs dark:border-zinc-700">
                      {t("categoryNone")}
                    </button>
                  </span>
                </div>
                <div className="grid gap-1 sm:grid-cols-2">
                  {list.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={chosen.includes(s.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, s.id] : c.filter((x) => x !== s.id)))} />
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending} onClick={() => save(() => setAuthorizedServicesAction(locationId, barberId, chosen))} className={primary}>
            {t("save")}
          </button>
          <span className="text-xs text-zinc-500">{t("chosenCount", { count: chosen.length })}</span>
          {note}
        </div>
      </div>
    </div>
  );
}

function groupByCategory(services: AgendaService[], none: string): [string, AgendaService[]][] {
  const groups = new Map<string, AgendaService[]>();
  for (const s of services) {
    const key = s.category?.trim() || none;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function ServiceTimesCard({ locationId, services }: { locationId: string; services: AgendaService[] }) {
  const t = useTranslations("barbers.agendaSettings");
  const [values, setValues] = useState(Object.fromEntries(services.map((s) => [s.id, { duration: s.durationMinutes, prep: s.prepMinutes, finish: s.finishMinutes }])));
  const { pending, save, note } = useSaver();
  const changed = services.filter((s) => {
    const v = values[s.id];
    return v.duration !== s.durationMinutes || v.prep !== s.prepMinutes || v.finish !== s.finishMinutes;
  });
  const th = "px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500";
  const num = (id: string, k: "duration" | "prep" | "finish") => (
    <input
      type="number"
      min={0}
      step={5}
      value={values[id][k]}
      onChange={(e) => setValues((v) => ({ ...v, [id]: { ...v[id], [k]: Number(e.target.value) } }))}
      className={`${input} w-20 text-right tabular-nums`}
    />
  );

  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-black dark:text-white">{t("timesTitle")}</h2>
        <p className="text-sm text-zinc-500">{t("timesHint")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className={th}>{t("service")}</th>
              <th className={th}>{t("duration")}</th>
              <th className={th}>{t("prep")}</th>
              <th className={th}>{t("finish")}</th>
              <th className={th}>{t("total")}</th>
            </tr>
          </thead>
          <tbody>
            {services.map((s) => {
              const v = values[s.id];
              return (
                <tr key={s.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                  <td className="px-2 py-1.5 text-black dark:text-white">{s.name}</td>
                  <td className="px-2 py-1.5">{num(s.id, "duration")}</td>
                  <td className="px-2 py-1.5">{num(s.id, "prep")}</td>
                  <td className="px-2 py-1.5">{num(s.id, "finish")}</td>
                  <td className="px-2 py-1.5 tabular-nums text-zinc-500">{t("minutes", { n: v.duration + v.prep + v.finish })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={pending || changed.length === 0}
          onClick={() =>
            save(async () => {
              for (const s of changed) {
                const r = await setServiceTimesAction(locationId, s.id, values[s.id]);
                if (!r.ok) return r;
              }
              return { ok: true as const, data: null };
            })
          }
          className={primary}
        >
          {t("saveTimes", { count: changed.length })}
        </button>
        {note}
      </div>
    </section>
  );
}
