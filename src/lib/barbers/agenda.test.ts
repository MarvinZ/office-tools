import { describe, expect, it } from "vitest";
import {
  blocksOn,
  canMoveTo,
  fitsAt,
  fmtMinute,
  freeIntervals,
  locationHoursOn,
  minutesOf,
  slotConflicts,
  totalMinutes,
  totalPrice,
  workingOn,
  type BlockRow,
  type ScheduleRow,
} from "./agenda";

const MON = "2026-12-07";
const SUN = "2026-12-06";

describe("location hours", () => {
  it("defaults to 9–19 Mon–Sat and 10–16 Sunday", () => {
    expect(locationHoursOn(MON, [], [])).toEqual({ start: 540, end: 1140 });
    expect(locationHoursOn(SUN, [], [])).toEqual({ start: 600, end: 960 });
  });
  it("uses the configured weekday, closed weekdays and date ranges", () => {
    const hours = [{ weekday: 1, openMinute: 480, closeMinute: 1200 }, { weekday: 0, openMinute: null, closeMinute: null }];
    expect(locationHoursOn(MON, hours, [])).toEqual({ start: 480, end: 1200 });
    expect(locationHoursOn(SUN, hours, [])).toBeNull();
    const holiday = [{ dateFrom: MON, dateTo: MON, openMinute: null, closeMinute: null }];
    expect(locationHoursOn(MON, hours, holiday)).toBeNull();
    const special = [{ dateFrom: "2026-12-01", dateTo: "2026-12-31", openMinute: 540, closeMinute: 1260 }];
    expect(locationHoursOn(MON, hours, special)).toEqual({ start: 540, end: 1260 });
  });
});

describe("collaborator schedule", () => {
  const perm = (weekday: number, start: number, end: number, locationId = "L1"): ScheduleRow => ({ locationId, weekday, startMinute: start, endMinute: end, validFrom: null, validTo: null });
  it("no schedule = follows the location", () => {
    expect(workingOn(MON, "L1", [])).toBeNull();
  });
  it("permanent rows per weekday and location; split shifts", () => {
    const rows = [perm(1, 540, 780), perm(1, 840, 1140), perm(2, 540, 1140), perm(1, 600, 700, "L2")];
    expect(workingOn(MON, "L1", rows)).toEqual([{ start: 540, end: 780 }, { start: 840, end: 1140 }]);
    expect(workingOn(SUN, "L1", rows)).toEqual([]); // not working Sundays
  });
  it("a temporary schedule replaces the permanent one in its period, days it omits are off", () => {
    const rows = [perm(1, 540, 1140), perm(2, 540, 1140), { ...perm(2, 600, 900), validFrom: "2026-12-01", validTo: "2026-12-31" }];
    expect(workingOn(MON, "L1", rows)).toEqual([]);
    expect(workingOn("2026-12-08", "L1", rows)).toEqual([{ start: 600, end: 900 }]);
    expect(workingOn("2027-01-04", "L1", rows)).toEqual([{ start: 540, end: 1140 }]);
  });
});

describe("blocks", () => {
  const lunch: BlockRow = { id: "b1", kind: "lunch", dateFrom: "2026-12-01", dateTo: null, weekdays: [1, 2, 3, 4, 5], startMinute: 720, endMinute: 780, skipDates: ["2026-12-08"] };
  const vacation: BlockRow = { id: "b2", kind: "vacation", dateFrom: "2026-12-20", dateTo: "2026-12-24", weekdays: null, startMinute: null, endMinute: null, skipDates: [] };
  it("weekly lunch, skipped dates, whole-day ranges, deleted", () => {
    expect(blocksOn(MON, [lunch]).map((b) => [b.start, b.end])).toEqual([[720, 780]]);
    expect(blocksOn("2026-12-08", [lunch])).toEqual([]);
    expect(blocksOn(SUN, [lunch])).toEqual([]);
    expect(blocksOn("2026-12-22", [vacation]).map((b) => [b.start, b.end])).toEqual([[0, 1440]]);
    expect(blocksOn("2026-12-25", [vacation])).toEqual([]);
    expect(blocksOn(MON, [{ ...lunch, deletedAt: new Date() }])).toEqual([]);
  });
});

describe("conflicts and availability", () => {
  const open = { start: 540, end: 1140 };
  const blocks = blocksOn(MON, [{ id: "b1", kind: "lunch", dateFrom: MON, dateTo: MON, weekdays: null, startMinute: 720, endMinute: 780, skipDates: [] }]);
  const appointments = [
    { id: "a1", startMinute: 600, endMinute: 660, status: "confirmed", customerName: "Ana" },
    { id: "a2", startMinute: 900, endMinute: 960, status: "cancelled" },
  ];
  it("the whole block must fit, not only its start", () => {
    // 11:30 + 60 min runs into lunch at 12:00.
    const c = slotConflicts({ slot: { start: 690, end: 750 }, open, working: null, blocks, appointments });
    expect(c).toEqual([{ kind: "block", id: "b1", blockKind: "lunch", start: 720, end: 780 }]);
  });
  it("reports the appointment in the way; cancelled ones free their time; moving ignores itself", () => {
    expect(slotConflicts({ slot: { start: 630, end: 690 }, open, working: null, blocks, appointments })).toEqual([
      { kind: "appointment", id: "a1", start: 600, end: 660, customerName: "Ana" },
    ]);
    expect(slotConflicts({ slot: { start: 900, end: 960 }, open, working: null, blocks, appointments })).toEqual([]);
    expect(slotConflicts({ slot: { start: 630, end: 690 }, open, working: null, blocks, appointments, ignoreAppointmentId: "a1" })).toEqual([]);
  });
  it("closed day, past closing time, outside the person's hours", () => {
    expect(slotConflicts({ slot: { start: 600, end: 660 }, open: null, working: null, blocks: [], appointments: [] })).toEqual([{ kind: "closed" }]);
    expect(slotConflicts({ slot: { start: 1110, end: 1170 }, open, working: null, blocks: [], appointments: [] })).toEqual([{ kind: "outsideHours", open }]);
    expect(slotConflicts({ slot: { start: 600, end: 660 }, open, working: [{ start: 780, end: 1140 }], blocks: [], appointments: [] })).toEqual([{ kind: "outsideSchedule" }]);
  });
  it("free intervals and fitting", () => {
    const free = freeIntervals({ open, working: [{ start: 540, end: 1080 }], blocks, appointments });
    expect(free).toEqual([{ start: 540, end: 600 }, { start: 660, end: 720 }, { start: 780, end: 1080 }]);
    expect(fitsAt(660, 60, free)).toBe(true);
    expect(fitsAt(690, 60, free)).toBe(false);
    expect(fitsAt(1050, 45, free)).toBe(false);
  });
});

describe("services, statuses, times", () => {
  it("total duration includes preparation and finishing", () => {
    const s = [{ durationMinutes: 30, prepMinutes: 5, finishMinutes: 10, price: 8000.1 }, { durationMinutes: 20, prepMinutes: 0, finishMinutes: 0, price: 4000.2 }];
    expect(totalMinutes(s)).toBe(65);
    expect(totalPrice(s)).toBe(12000.3);
  });
  it("status flow", () => {
    expect(canMoveTo("pending", "confirmed")).toBe(true);
    expect(canMoveTo("finished", "pending")).toBe(false);
    expect(canMoveTo("charged", "cancelled")).toBe(false);
    expect(canMoveTo("confirmed", "no_show")).toBe(true);
  });
  it("hh:mm", () => {
    expect(minutesOf("9:30")).toBe(570);
    expect(minutesOf("25:00")).toBeNull();
    expect(fmtMinute(570)).toBe("09:30");
  });
});
