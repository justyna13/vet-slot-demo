/** `computeStats` with hand-computed numbers (plan Stage 7: stats match known data). */
import { describe, expect, it } from "vitest";

import {
  computeStats,
  type StatsAppointment,
} from "../../server/admin/stats-compute";
import { localTimeToUtc } from "../../server/time/clinic-time";

const ZONE = "Europe/Warsaw";
const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(localTimeToUtc(date, h * 60 + m, ZONE));
};
const visit = (
  date: string,
  from: string,
  to: string,
  status: StatsAppointment["status"],
  doctorId = "d1",
  visitTypeId = "general",
): StatsAppointment => ({
  startsAt: at(date, from),
  endsAt: at(date, to),
  status,
  doctorId,
  visitTypeId,
});

// Monday 2026-03-02 and Tuesday 2026-03-03.
const doctors = [
  {
    id: "d1",
    displayName: "Dr A",
    active: true,
    // Monday 08-12 and 13-16 (7 h), Tuesday 08-12 (4 h).
    workingHours: [
      { weekday: 1, startMin: 480, endMin: 720 },
      { weekday: 1, startMin: 780, endMin: 960 },
      { weekday: 2, startMin: 480, endMin: 720 },
    ],
    // Tuesday 10:00-12:00 off.
    timeOff: [
      {
        start: at("2026-03-03", "10:00").getTime(),
        end: at("2026-03-03", "12:00").getTime(),
      },
    ],
  },
  {
    id: "d2",
    displayName: "Dr B",
    active: false,
    workingHours: [{ weekday: 1, startMin: 480, endMin: 960 }],
    timeOff: [],
  },
  {
    id: "d3",
    displayName: "Dr C",
    active: true,
    workingHours: [],
    timeOff: [],
  },
];

describe("computeStats", () => {
  const stats = computeStats({
    from: "2026-03-02",
    to: "2026-03-03",
    zone: ZONE,
    doctors,
    visitTypeCodes: new Map([
      ["general", "general_checkup"],
      ["vaccination", "vaccination"],
    ]),
    appointments: [
      visit("2026-03-02", "08:00", "08:30", "completed"),
      visit("2026-03-02", "09:00", "09:30", "no_show"),
      visit("2026-03-02", "10:00", "10:30", "cancelled"),
      visit("2026-03-02", "11:30", "12:30", "completed", "d1", "vaccination"),
      visit("2026-03-03", "08:00", "09:00", "confirmed", "d1", "vaccination"),
      // In the time off (an urgent visit): not booked time.
      visit("2026-03-03", "10:00", "10:30", "completed"),
      visit("2026-03-02", "08:00", "08:30", "completed", "d2"),
    ],
  });

  it("counts statuses and rates", () => {
    expect(stats.totals).toEqual({
      appointments: 7,
      confirmed: 1,
      completed: 4,
      cancelled: 1,
      noShow: 1,
    });
    expect(stats.cancellationRate).toBe(Math.round((1 / 7) * 10_000) / 10_000);
    expect(stats.noShowRate).toBe(0.2);
  });

  it("computes occupancy inside working hours minus time off", () => {
    // d1 available: Monday 420 min + Tuesday 120 min = 540.
    // Booked: 30 + 30 + 30 (11:30-12:00; 12:00-12:30 is the lunch break) + 60.
    expect(stats.doctors).toEqual([
      {
        id: "d1",
        displayName: "Dr A",
        appointments: 5,
        bookedMinutes: 150,
        availableMinutes: 540,
        occupancyRate: 0.2778,
      },
      {
        id: "d2",
        displayName: "Dr B",
        appointments: 1,
        bookedMinutes: 0,
        availableMinutes: 0,
        occupancyRate: null,
      },
    ]);
    expect(stats.occupancy).toEqual({
      bookedMinutes: 150,
      availableMinutes: 540,
      rate: 0.2778,
    });
  });

  it("lists visits per day and the top visit types", () => {
    expect(stats.perDay).toEqual([
      { date: "2026-03-02", appointments: 4, cancelled: 1 },
      { date: "2026-03-03", appointments: 2, cancelled: 0 },
    ]);
    expect(stats.topVisitTypes).toEqual([
      { visitTypeId: "general", code: "general_checkup", appointments: 4 },
      { visitTypeId: "vaccination", code: "vaccination", appointments: 2 },
    ]);
  });

  it("handles an empty range and DST days", () => {
    const empty = computeStats({
      from: "2026-03-29",
      to: "2026-03-29",
      zone: ZONE,
      doctors: [
        {
          id: "d1",
          displayName: "Dr A",
          active: true,
          // Sunday 01:00-04:00 spans the spring-forward gap: 2 real hours.
          workingHours: [{ weekday: 7, startMin: 60, endMin: 240 }],
          timeOff: [],
        },
      ],
      visitTypeCodes: new Map(),
      appointments: [],
    });
    expect(empty.cancellationRate).toBeNull();
    expect(empty.noShowRate).toBeNull();
    expect(empty.occupancy).toEqual({
      bookedMinutes: 0,
      availableMinutes: 120,
      rate: 0,
    });
    expect(empty.perDay).toEqual([
      { date: "2026-03-29", appointments: 0, cancelled: 0 },
    ]);
  });
});
