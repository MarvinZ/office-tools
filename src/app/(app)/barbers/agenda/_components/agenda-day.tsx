"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { unwrap } from "@/lib/barbers/errors";
import { fmtColones } from "@/lib/barbers/currency";
import { canMoveTo, CHARGEABLE, FINAL, fmtMinute, SLOT_MINUTES, type AppointmentStatus, type Interval } from "@/lib/barbers/agenda";
import type { BarbersRole } from "@/lib/barbers/permissions";
import type { AgendaAppointment, AgendaBlock, AgendaColumn, AgendaDay } from "@/services/barbers/agenda";
import AppointmentDialog from "./appointment-dialog";
import { STATUS_STYLE } from "./status-style";
import { removeBlockAction, setAppointmentStatusAction } from "../actions";
import { BarberAvatar } from "../../_components/barber-avatar";

const PPM = 1.4; // pixels per minute (84 px per hour)
const NEXT_BUTTONS: AppointmentStatus[] = ["confirmed", "arrived", "in_progress", "finished", "no_show", "cancelled"];

/** Minutes since midnight in Costa Rica now. */
function nowInCostaRica(): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Costa_Rica", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Side-by-side lanes for appointments that overlap (only possible after an admin override). */
function lanes(list: AgendaAppointment[]) {
  const ends: number[] = [];
  const lane = new Map<string, number>();
  for (const a of [...list].sort((x, y) => x.startMinute - y.startMinute)) {
    let i = ends.findIndex((e) => e <= a.startMinute);
    if (i === -1) i = ends.push(0) - 1;
    ends[i] = a.endMinute;
    lane.set(a.id, i);
  }
  return { lane, count: Math.max(1, ends.length) };
}

type Selected =
  | { type: "new"; barberId: string; start: number }
  | { type: "edit"; appointment: AgendaAppointment }
  | { type: "appointment"; id: string }
  | { type: "block"; block: AgendaBlock; barberId: string }
  | null;

export default function AgendaDayView({ day, today, role }: { day: AgendaDay; today: string; role: BarbersRole }) {
  const t = useTranslations("barbers.agenda");
  const router = useRouter();
  const [selected, setSelected] = useState<Selected>(null);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (day.date !== today) return;
    const tick = () => setNow(nowInCostaRica());
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [day.date, today]);

  // Visible range: the location's hours, widened to whatever is booked or scheduled.
  const spans = day.columns.flatMap((c) => [...c.appointments.map((a) => ({ start: a.startMinute, end: a.endMinute })), ...(c.working ?? [])]);
  const from = Math.floor(Math.min(day.open?.start ?? 480, ...spans.map((s) => s.start)) / 60) * 60;
  const to = Math.ceil(Math.max(day.open?.end ?? 1200, ...spans.map((s) => s.end)) / 60) * 60;
  const height = (to - from) * PPM;
  const y = (m: number) => (m - from) * PPM;
  const hours: number[] = [];
  for (let h = from; h < to; h += 60) hours.push(h);

  const available = (c: AgendaColumn): Interval[] => {
    if (!day.open) return [];
    return (c.working ?? [day.open]).map((w) => ({ start: Math.max(w.start, day.open!.start), end: Math.min(w.end, day.open!.end) })).filter((w) => w.end > w.start);
  };

  const close = () => {
    setSelected(null);
    router.refresh();
  };
  const openAppointment = selected?.type === "appointment" ? day.columns.flatMap((c) => c.appointments).find((a) => a.id === selected.id) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          {day.open ? t("openHours", { from: fmtMinute(day.open.start), to: fmtMinute(day.open.end) }) : t("closedToday")}
        </p>
        {day.columns.some((c) => c.assigned) && (
          <button
            type="button"
            onClick={() => setSelected({ type: "new", barberId: day.columns.find((c) => c.assigned)!.barberId, start: Math.max(day.open?.start ?? 540, now != null ? Math.ceil(now / SLOT_MINUTES) * SLOT_MINUTES : 0) })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-black px-3 py-2 text-sm font-medium text-white dark:bg-white dark:text-black"
          >
            <Plus size={16} /> {t("newAppointment")}
          </button>
        )}
      </div>

      {day.columns.length === 0 ? (
        <p className="text-sm text-zinc-500">{t("nobodyHere")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="flex min-w-fit">
            {/* Time axis */}
            <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
              <div className="h-12 border-b border-zinc-200 dark:border-zinc-800" />
              <div className="relative" style={{ height }}>
                {hours.map((h) => (
                  <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[11px] tabular-nums text-zinc-400" style={{ top: y(h) }}>
                    {h === from ? "" : fmtMinute(h)}
                  </span>
                ))}
              </div>
            </div>

            {day.columns.map((c) => {
              const { lane, count } = lanes(c.appointments);
              return (
                <div key={c.barberId} className="w-48 shrink-0 border-r border-zinc-200 last:border-r-0 dark:border-zinc-800">
                  <div className="flex h-12 items-center gap-2 border-b border-zinc-200 px-2 dark:border-zinc-800">
                    <BarberAvatar name={c.name} photoUrl={c.photoUrl} />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium text-black dark:text-white">{c.name}</span>
                      <span className="truncate text-[11px] text-zinc-500">
                        {!c.assigned ? t("notAssigned") : c.working && c.working.length === 0 ? t("dayOff") : (c.specialty ?? "")}
                      </span>
                    </div>
                  </div>
                  <div
                    className="relative cursor-pointer bg-zinc-100 dark:bg-zinc-900/70"
                    style={{ height }}
                    onClick={(e) => {
                      if (!c.assigned) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const m = from + Math.floor((e.clientY - rect.top) / PPM / SLOT_MINUTES) * SLOT_MINUTES;
                      setSelected({ type: "new", barberId: c.barberId, start: m });
                    }}
                  >
                    {available(c).map((w, i) => (
                      <div key={i} className="pointer-events-none absolute inset-x-0 bg-white dark:bg-zinc-950" style={{ top: y(w.start), height: (w.end - w.start) * PPM }} />
                    ))}
                    {hours.map((h) => (
                      <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-zinc-200/70 dark:border-zinc-800/70" style={{ top: y(h) }} />
                    ))}
                    {c.blocks.map((b) => {
                      const s = Math.max(b.start, from);
                      const e = Math.min(b.end, to);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setSelected({ type: "block", block: b, barberId: c.barberId });
                          }}
                          className="absolute inset-x-1 overflow-hidden rounded-md border border-zinc-300 bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(113,113,122,0.15)_6px,rgba(113,113,122,0.15)_12px)] px-1.5 py-0.5 text-left text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                          style={{ top: y(s), height: Math.max(16, (e - s) * PPM) }}
                        >
                          {t(`blockKind.${b.kind}`)}
                          {b.reason ? ` · ${b.reason}` : ""}
                        </button>
                      );
                    })}
                    {c.appointments.map((a) => {
                      const w = 100 / count;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setSelected({ type: "appointment", id: a.id });
                          }}
                          className={`absolute overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm ${STATUS_STYLE[a.status] ?? ""}`}
                          style={{ top: y(a.startMinute), height: Math.max(18, (a.endMinute - a.startMinute) * PPM - 2), left: `calc(${lane.get(a.id)! * w}% + 2px)`, width: `calc(${w}% - 4px)` }}
                        >
                          <span className="font-semibold tabular-nums">{fmtMinute(a.startMinute)}</span> {a.customerName}
                          <span className="block truncate opacity-80">{a.services.map((s) => s.serviceName).join(", ")}</span>
                        </button>
                      );
                    })}
                    {now != null && now >= from && now <= to && (
                      <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: y(now) }} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Legend />

      {(selected?.type === "new" || selected?.type === "edit") && (
        <AppointmentDialog
          day={day}
          role={role}
          initial={selected.type === "new" ? { barberId: selected.barberId, start: selected.start } : { barberId: selected.appointment.barberId, start: selected.appointment.startMinute }}
          editing={selected.type === "edit" ? selected.appointment : null}
          onClose={close}
        />
      )}
      {openAppointment && (
        <AppointmentPanel
          appointment={openAppointment}
          barberName={day.columns.find((c) => c.barberId === openAppointment.barberId)?.name ?? ""}
          locationId={day.locationId}
          onEdit={() => setSelected({ type: "edit", appointment: openAppointment })}
          onClose={close}
        />
      )}
      {selected?.type === "block" && <BlockPanel block={selected.block} date={day.date} role={role} onClose={close} />}
    </div>
  );
}

function Legend() {
  const t = useTranslations("barbers.agenda.status");
  return (
    <div className="flex flex-wrap gap-1.5 text-[11px]">
      {Object.entries(STATUS_STYLE).map(([k, cls]) => (
        <span key={k} className={`rounded border px-1.5 py-0.5 ${cls}`}>
          {t(k)}
        </span>
      ))}
    </div>
  );
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="flex h-full w-full max-w-sm flex-col gap-4 overflow-y-auto border-l border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-black dark:text-white">{title}</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-black dark:hover:text-white">
            ✕
          </button>
        </div>
        {children}
      </aside>
    </div>
  );
}

function AppointmentPanel({
  appointment: a,
  barberName,
  locationId,
  onEdit,
  onClose,
}: {
  appointment: AgendaAppointment;
  barberName: string;
  locationId: string;
  onEdit: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("barbers.agenda");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const final = (FINAL as string[]).includes(a.status);

  function move(to: AppointmentStatus) {
    let reason: string | null = null;
    if (to === "cancelled") {
      reason = window.prompt(t("cancelReason"));
      if (reason == null) return;
      if (!reason.trim()) return setError(t("reasonMissing"));
    }
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(setAppointmentStatusAction(a.id, to, reason));
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
      }
    });
  }

  const row = "flex justify-between gap-3 text-sm";
  return (
    <Panel title={a.customerName} onClose={onClose}>
      <span className={`w-fit rounded border px-2 py-0.5 text-xs ${STATUS_STYLE[a.status]}`}>{t(`status.${a.status}`)}</span>
      <div className="flex flex-col gap-1.5">
        <p className={row}>
          <span className="text-zinc-500">{t("when")}</span>
          <span className="tabular-nums">
            {a.businessDate} · {fmtMinute(a.startMinute)}–{fmtMinute(a.endMinute)}
          </span>
        </p>
        <p className={row}>
          <span className="text-zinc-500">{t("collaborator")}</span>
          <span>{barberName}</span>
        </p>
        {a.customerPhone && (
          <p className={row}>
            <span className="text-zinc-500">{t("phone")}</span>
            <a href={`tel:${a.customerPhone}`} className="underline">{a.customerPhone}</a>
          </p>
        )}
        <div className="flex flex-col gap-0.5 text-sm">
          <span className="text-zinc-500">{t("services")}</span>
          {a.services.map((s, i) => (
            <span key={i} className="flex justify-between">
              <span>{s.serviceName}</span>
              <span className="tabular-nums text-zinc-500">{fmtColones(s.price)}</span>
            </span>
          ))}
          <span className="flex justify-between border-t border-zinc-200 pt-1 font-medium dark:border-zinc-800">
            <span>{t("estimated")}</span>
            <span className="tabular-nums">{fmtColones(a.estimatedPrice)}</span>
          </span>
        </div>
        {a.origin && (
          <p className={row}>
            <span className="text-zinc-500">{t("origin")}</span>
            <span>{t.has(`origins.${a.origin}`) ? t(`origins.${a.origin}`) : a.origin}</span>
          </p>
        )}
        {a.notes && <p className="text-sm text-zinc-600 dark:text-zinc-300">{a.notes}</p>}
        {a.overlapReason && <p className="text-xs text-amber-700 dark:text-amber-400">{t("overlapNote", { reason: a.overlapReason })}</p>}
        {a.statusReason && <p className="text-xs text-zinc-500">{t("statusReasonNote", { reason: a.statusReason })}</p>}
      </div>

      {!final && (
        <div className="flex flex-wrap gap-2">
          {NEXT_BUTTONS.filter((s) => canMoveTo(a.status, s)).map((s) => (
            <button
              key={s}
              type="button"
              disabled={pending}
              onClick={() => move(s)}
              className={`rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50 ${s === "cancelled" || s === "no_show" ? "border-red-200 text-red-700 dark:border-red-900 dark:text-red-400" : "border-zinc-200 dark:border-zinc-700"}`}
            >
              {t(`move.${s}`)}
            </button>
          ))}
          <button type="button" disabled={pending} onClick={onEdit} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm dark:border-zinc-700">
            {t("edit")}
          </button>
        </div>
      )}
      {CHARGEABLE.includes(a.status) && (
        <Link href={`/barbers?locationId=${locationId}&appointment=${a.id}`} className="rounded-lg bg-black px-4 py-2 text-center text-sm font-medium text-white dark:bg-white dark:text-black">
          {t("charge")}
        </Link>
      )}
      {a.status === "charged" && <p className="text-sm text-green-700 dark:text-green-400">{t("chargedNote")}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </Panel>
  );
}

function BlockPanel({ block, date, role, onClose }: { block: AgendaBlock; date: string; role: BarbersRole; onClose: () => void }) {
  const t = useTranslations("barbers.agenda");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const locked = block.kind === "lunch" && role !== "admin";

  function remove(onlyDate: string | null) {
    const reason = window.prompt(t("removeReason"));
    if (reason == null) return;
    if (!reason.trim()) return setError(t("reasonMissing"));
    setError(null);
    startTransition(async () => {
      try {
        await unwrap(removeBlockAction(block.id, reason, onlyDate));
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : t("errorGeneric"));
      }
    });
  }

  return (
    <Panel title={t(`blockKind.${block.kind}`)} onClose={onClose}>
      <p className="text-sm tabular-nums">{block.start === 0 && block.end === 1440 ? t("wholeDay") : `${fmtMinute(block.start)}–${fmtMinute(block.end)}`}</p>
      {block.reason && <p className="text-sm text-zinc-600 dark:text-zinc-300">{block.reason}</p>}
      {block.recurring && <p className="text-xs text-zinc-500">{t("recurringNote")}</p>}
      {locked ? (
        <p className="text-xs text-zinc-500">{t("lunchLocked")}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {block.recurring && (
            <button type="button" disabled={pending} onClick={() => remove(date)} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-zinc-700">
              {t("removeThisDay")}
            </button>
          )}
          <button type="button" disabled={pending} onClick={() => remove(null)} className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50 dark:border-red-900 dark:text-red-400">
            {block.recurring ? t("removeAll") : t("remove")}
          </button>
        </div>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </Panel>
  );
}
