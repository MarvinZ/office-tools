"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { unwrap } from "@/lib/barbers/errors";
import { fmtColones } from "@/lib/barbers/currency";
import { BLOCK_KINDS, fmtMinute, minutesOf, slotConflicts, totalMinutes, totalPrice, type Conflict } from "@/lib/barbers/agenda";
import type { BarbersRole } from "@/lib/barbers/permissions";
import type { AgendaAppointment, AgendaDay } from "@/services/barbers/agenda";
import ClientPicker, { type PickedClient } from "../../_components/client-picker";
import { bookAppointmentAction, createBlockAction, updateAppointmentAction } from "../actions";

const ORIGINS = ["phone", "whatsapp", "walkIn", "social", "other"] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]; // Monday first

const input = "rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm text-black dark:border-zinc-700 dark:bg-zinc-900 dark:text-white";
const label = "flex flex-col gap-1 text-xs text-zinc-500";

export function ConflictList({ conflicts }: { conflicts: Conflict[] }) {
  const t = useTranslations("barbers.agenda.conflict");
  const tb = useTranslations("barbers.agenda.blockKind");
  return (
    <ul className="flex flex-col gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      {conflicts.map((c, i) => (
        <li key={i} className="flex items-center gap-1.5">
          <AlertTriangle size={13} />
          {c.kind === "closed"
            ? t("closed")
            : c.kind === "outsideHours"
              ? t("outsideHours", { from: fmtMinute(c.open.start), to: fmtMinute(c.open.end) })
              : c.kind === "outsideSchedule"
                ? t("outsideSchedule")
                : c.kind === "block"
                  ? t("block", { kind: tb(c.blockKind), from: fmtMinute(c.start), to: fmtMinute(c.end) })
                  : t("appointment", { name: c.customerName ?? "", from: fmtMinute(c.start), to: fmtMinute(c.end) })}
        </li>
      ))}
    </ul>
  );
}

/**
 * New appointment (or block) at a slot, or edit an existing appointment.
 * Conflicts are shown as you type (same rules as the server) and block
 * saving; only an admin may book over them, with a reason.
 */
export default function AppointmentDialog({
  day,
  role,
  initial,
  editing,
  onClose,
}: {
  day: AgendaDay;
  role: BarbersRole;
  initial: { barberId: string; start: number };
  editing?: AgendaAppointment | null;
  onClose: () => void;
}) {
  const t = useTranslations("barbers.agenda");
  const [tab, setTab] = useState<"appointment" | "block">("appointment");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const bookable = day.columns.filter((c) => c.assigned);

  // Appointment fields
  const [barberId, setBarberId] = useState(editing?.barberId ?? initial.barberId);
  const [date, setDate] = useState(editing?.businessDate ?? day.date);
  const [time, setTime] = useState(fmtMinute(editing?.startMinute ?? initial.start));
  const [client, setClient] = useState<PickedClient>({ id: editing?.clientId ?? null, name: editing?.customerName ?? "" });
  const [phone, setPhone] = useState(editing?.customerPhone ?? "");
  const [serviceIds, setServiceIds] = useState<string[]>(editing?.services.map((s) => s.serviceId) ?? []);
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [origin, setOrigin] = useState(editing?.origin ?? "");
  const [search, setSearch] = useState("");
  const [serverConflicts, setServerConflicts] = useState<Conflict[] | null>(null);
  const [overrideReason, setOverrideReason] = useState("");

  const column = day.columns.find((c) => c.barberId === barberId);
  // Only the services an admin assigned to this person (none = can't be booked yet).
  const allowed = column ? day.services.filter((s) => column.authorized.includes(s.id)) : [];
  const shown = allowed.filter((s) => !search.trim() || s.name.toLowerCase().includes(search.trim().toLowerCase()));
  const chosen = serviceIds.map((id) => day.services.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s);
  const minutes = totalMinutes(chosen);
  const start = minutesOf(time);
  const end = start == null ? null : start + minutes;

  // Same check as the server, live, while the date is the one on screen.
  const liveConflicts =
    !column || start == null || minutes === 0 || date !== day.date
      ? []
      : slotConflicts({
      slot: { start, end: start + minutes },
      open: day.open,
      working: column.working,
      blocks: column.blocks.map((b) => ({
        start: b.start,
        end: b.end,
        block: { id: b.id, kind: b.kind, dateFrom: date, dateTo: date, weekdays: null, startMinute: b.start, endMinute: b.end, skipDates: [] },
      })),
      appointments: column.appointments,
      ignoreAppointmentId: editing?.id ?? null,
    });
  const conflicts = serverConflicts ?? liveConflicts;

  function saveAppointment(withOverride: boolean) {
    if (start == null) return setError(t("invalidTime"));
    setError(null);
    const payload = {
      locationId: day.locationId,
      barberId,
      date,
      startMinute: start,
      serviceIds,
      clientId: client.id,
      customerName: client.name,
      customerPhone: phone || null,
      notes: notes || null,
      origin: origin || null,
      overlapReason: withOverride ? overrideReason : null,
    };
    startTransition(async () => {
      try {
        const r = await unwrap(editing ? updateAppointmentAction(editing.id, payload) : bookAppointmentAction(payload));
        if (r.ok) onClose();
        else setServerConflicts(r.conflicts);
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
      }
    });
  }

  // Block fields
  const [kind, setKind] = useState<string>(role === "admin" ? "lunch" : "break");
  const [from, setFrom] = useState(day.date);
  const [to, setTo] = useState(day.date);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [wholeDay, setWholeDay] = useState(false);
  const [bStart, setBStart] = useState(fmtMinute(initial.start));
  const [bEnd, setBEnd] = useState(fmtMinute(Math.min(1440, initial.start + 60)));
  const [reason, setReason] = useState("");

  function saveBlock() {
    const s = wholeDay ? null : minutesOf(bStart);
    const e = wholeDay ? null : minutesOf(bEnd);
    if (!wholeDay && (s == null || e == null || e <= s)) return setError(t("invalidTime"));
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(
          createBlockAction({
            locationId: day.locationId,
            barberId,
            kind: kind as (typeof BLOCK_KINDS)[number],
            dateFrom: from,
            dateTo: to || null,
            weekdays: weekdays.length ? weekdays : null,
            startMinute: s,
            endMinute: e,
            reason: reason || null,
          })
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : t("errorGeneric"));
      }
    });
  }

  const primary = "rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-zinc-200";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-10 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          {editing ? (
            <h2 className="text-lg font-semibold text-black dark:text-white">{t("editTitle")}</h2>
          ) : (
            <div className="flex gap-1">
              {(["appointment", "block"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`rounded-lg px-3 py-1.5 text-sm ${tab === k ? "bg-black text-white dark:bg-white dark:text-black" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
                >
                  {t(k === "appointment" ? "newAppointment" : "newBlock")}
                </button>
              ))}
            </div>
          )}
          <button onClick={onClose} className="text-zinc-400 hover:text-black dark:hover:text-white" aria-label={t("close")}>
            ✕
          </button>
        </div>

        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={label}>
              {t("collaborator")}
              <select
                value={barberId}
                onChange={(e) => {
                  setBarberId(e.target.value);
                  setServerConflicts(null);
                }}
                className={input}
              >
                {bookable.map((c) => (
                  <option key={c.barberId} value={c.barberId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {tab === "appointment" && (
              <>
                <label className={label}>
                  {t("date")}
                  <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setServerConflicts(null); }} className={input} />
                </label>
                <label className={label}>
                  {t("startTime")}
                  <input type="time" step={900} value={time} onChange={(e) => { setTime(e.target.value); setServerConflicts(null); }} className={input} />
                </label>
              </>
            )}
          </div>

          {tab === "appointment" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className={label}>
                  {t("client")}
                  <ClientPicker value={client} onChange={setClient} />
                </div>
                <label className={label}>
                  {t("phone")}
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={input} />
                </label>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-500">{t("services")}</span>
                  {allowed.length > 8 && <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchService")} className={`${input} w-48`} />}
                </div>
                {column && column.authorized.length === 0 ? (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">{t("noServicesAssigned")}</p>
                ) : (
                  column && <p className="text-[11px] text-zinc-400">{t("authorizedOnly")}</p>
                )}
                <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-zinc-200 p-2 sm:grid-cols-2 dark:border-zinc-800">
                  {shown.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-900">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={serviceIds.includes(s.id)}
                        onChange={(e) => {
                          setServerConflicts(null);
                          setServiceIds((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((i) => i !== s.id)));
                        }}
                      />
                      <span className="flex flex-col">
                        <span className="text-black dark:text-white">{s.name}</span>
                        <span className="text-[11px] text-zinc-500">
                          {t("minutesShort", { n: s.durationMinutes + s.prepMinutes + s.finishMinutes })} · {fmtColones(s.price)}
                        </span>
                      </span>
                    </label>
                  ))}
                  {shown.length === 0 && <span className="text-xs text-zinc-400">{t("noServices")}</span>}
                </div>
              </div>

              {chosen.length > 0 && start != null && end != null && (
                <p className="text-sm text-zinc-600 dark:text-zinc-300">
                  {t("summary", { from: fmtMinute(start), to: fmtMinute(Math.min(end, 1440)), minutes, price: fmtColones(totalPrice(chosen)) })}
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}>
                  {t("origin")}
                  <select value={origin} onChange={(e) => setOrigin(e.target.value)} className={input}>
                    <option value="">—</option>
                    {ORIGINS.map((o) => (
                      <option key={o} value={o}>
                        {t(`origins.${o}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  {t("notes")}
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} />
                </label>
              </div>

              {conflicts.length > 0 && (
                <div className="flex flex-col gap-2">
                  <ConflictList conflicts={conflicts} />
                  {role === "admin" ? (
                    <label className={label}>
                      {t("overrideReason")}
                      <input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} className={input} />
                    </label>
                  ) : (
                    <p className="text-xs text-zinc-500">{t("overrideAdminOnly")}</p>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <button type="button" onClick={onClose} className="rounded-lg border border-zinc-200 px-4 py-2 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
                  {t("cancel")}
                </button>
                {conflicts.length > 0 && role === "admin" ? (
                  <button type="button" disabled={pending || !overrideReason.trim() || chosen.length === 0 || !client.name.trim()} onClick={() => saveAppointment(true)} className={primary}>
                    {t("saveAnyway")}
                  </button>
                ) : (
                  <button type="button" disabled={pending || conflicts.length > 0 || chosen.length === 0 || !client.name.trim()} onClick={() => saveAppointment(false)} className={primary}>
                    {pending ? t("saving") : t("save")}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={label}>
                  {t("blockKindLabel")}
                  <select value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
                    {BLOCK_KINDS.map((k) => (
                      <option key={k} value={k} disabled={k === "lunch" && role !== "admin"}>
                        {t(`blockKind.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  {t("from")}
                  <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
                </label>
                <label className={label}>
                  {t("until")}
                  <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={input} />
                </label>
              </div>
              <p className="-mt-2 text-[11px] text-zinc-400">{t("untilHint")}</p>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-zinc-500">{t("repeatOn")}</span>
                <div className="flex flex-wrap gap-1">
                  {WEEKDAYS.map((d, i) => (
                    <label key={d} className="flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs dark:border-zinc-700">
                      <input type="checkbox" checked={weekdays.includes(d)} onChange={(e) => setWeekdays((w) => (e.target.checked ? [...w, d] : w.filter((x) => x !== d)))} />
                      {(t.raw("weekdaysShort") as string[])[i]}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                  <input type="checkbox" checked={wholeDay} onChange={(e) => setWholeDay(e.target.checked)} />
                  {t("wholeDay")}
                </label>
                {!wholeDay && (
                  <>
                    <label className={label}>
                      {t("from")}
                      <input type="time" step={900} value={bStart} onChange={(e) => setBStart(e.target.value)} className={input} />
                    </label>
                    <label className={label}>
                      {t("to")}
                      <input type="time" step={900} value={bEnd} onChange={(e) => setBEnd(e.target.value)} className={input} />
                    </label>
                  </>
                )}
              </div>
              <label className={label}>
                {t(kind === "other" ? "reasonRequired" : "reasonOptional")}
                <input value={reason} onChange={(e) => setReason(e.target.value)} className={input} />
              </label>
              <div className="flex justify-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <button type="button" onClick={onClose} className="rounded-lg border border-zinc-200 px-4 py-2 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
                  {t("cancel")}
                </button>
                <button type="button" disabled={pending || (kind === "other" && !reason.trim())} onClick={saveBlock} className={primary}>
                  {pending ? t("saving") : t("saveBlock")}
                </button>
              </div>
            </>
          )}
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}
