import { describe, expect, it } from "vitest";

import {
  bookingWindow,
  checkSlot,
  computeSlots,
  freeRoomIds,
  gridStarts,
  type AvailabilityContext,
  type BookingPolicy,
  type DoctorSchedule,
} from "../../server/availability/compute";
import { localTimeToUtc } from "../../server/time/clinic-time";

const ZONE = "Europe/Warsaw";
const DATE = "2027-01-13"; // Wednesday, winter time (+01:00)

/** Instant of a clinic-local "HH:MM" on `date`. */
function at(time: string, date = DATE) {
  const [h, m] = time.split(":").map(Number);
  return localTimeToUtc(date, h * 60 + m, ZONE);
}

function local(instant: number) {
  return new Date(instant).toLocaleTimeString("pl-PL", {
    timeZone: ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

const range = (from: string, to: string, date = DATE) => ({
  start: at(from, date),
  end: at(to, date),
});

function doctor(overrides: Partial<DoctorSchedule> = {}): DoctorSchedule {
  return {
    id: "d1",
    displayName: "Dr A",
    workingHours: [{ startMin: 8 * 60, endMin: 12 * 60 }],
    timeOff: [],
    busy: [],
    ...overrides,
  };
}

function context(
  overrides: Partial<AvailabilityContext> = {},
): AvailabilityContext {
  return {
    date: DATE,
    settings: {
      timezone: ZONE,
      slotStepMin: 15,
      minNoticeMin: 120,
      bookingHorizonDays: 60,
    },
    visitType: { durationMin: 30, bufferMin: 0 },
    doctors: [doctor()],
    rooms: [{ id: "r1", busy: [] }],
    petBusy: [],
    ...overrides,
  };
}

// "now" one week before DATE, so min notice and horizon do not interfere.
const STAFF: BookingPolicy = {
  audience: "staff",
  now: at("12:00", "2027-01-06"),
};
const CLIENT: BookingPolicy = {
  audience: "client",
  now: at("12:00", "2027-01-06"),
};

const starts = (ctx: AvailabilityContext, policy: BookingPolicy = CLIENT) =>
  computeSlots(ctx, policy).map((slot) => local(slot.startsAt));

describe("computeSlots", () => {
  it("returns grid starts whose whole visit fits the working hours", () => {
    const result = starts(context());
    expect(result[0]).toBe("08:00");
    expect(result.at(-1)).toBe("11:30");
    expect(result).toHaveLength(15); // 08:00 ... 11:30 every 15 minutes
  });

  it("returns ISO-ready instants with endsAt = start + duration", () => {
    const [first] = computeSlots(context(), CLIENT);
    expect(first.startsAt).toBe(at("08:00"));
    expect(first.endsAt).toBe(at("08:30"));
    expect(first.doctors).toEqual([{ id: "d1", displayName: "Dr A" }]);
  });

  it("includes the buffer in the doctor's and room's occupancy", () => {
    const ctx = context({ visitType: { durationMin: 30, bufferMin: 15 } });
    expect(starts(ctx).at(-1)).toBe("11:15");
    expect(computeSlots(ctx, CLIENT)[0].endsAt).toBe(at("08:30"));
  });

  it("skips a lunch break and never lets a visit span it", () => {
    const ctx = context({
      doctors: [
        doctor({
          workingHours: [
            { startMin: 13 * 60, endMin: 15 * 60 },
            { startMin: 8 * 60, endMin: 12 * 60 },
          ],
        }),
      ],
    });
    const result = starts(ctx);
    expect(result).toContain("11:30");
    expect(result).not.toContain("11:45");
    expect(result).not.toContain("12:30");
    expect(result).toContain("13:00");
    expect(result.at(-1)).toBe("14:30");
  });

  it("allows a visit across adjacent working ranges without a break", () => {
    const ctx = context({
      doctors: [
        doctor({
          workingHours: [
            { startMin: 8 * 60, endMin: 12 * 60 },
            { startMin: 12 * 60, endMin: 14 * 60 },
          ],
        }),
      ],
    });
    expect(starts(ctx)).toContain("11:45");
  });

  it("removes doctor time off", () => {
    const ctx = context({
      doctors: [doctor({ timeOff: [range("09:00", "10:00")] })],
    });
    const result = starts(ctx);
    expect(result).toContain("08:30"); // ends exactly at 09:00
    expect(result).not.toContain("08:45");
    expect(result).not.toContain("09:45");
    expect(result).toContain("10:00");
  });

  it("removes the doctor's blocking appointments including their buffer", () => {
    const ctx = context({
      doctors: [doctor({ busy: [range("09:00", "09:45")] })],
    });
    const result = starts(ctx);
    expect(result).not.toContain("09:30");
    expect(result).toContain("09:45"); // adjacent is fine (half-open)
  });

  it("requires a free room for the whole occupied range", () => {
    const ctx = context({
      rooms: [
        { id: "r1", busy: [range("08:00", "10:00")] },
        { id: "r2", busy: [range("09:00", "11:00")] },
      ],
    });
    const result = starts(ctx);
    expect(result).toContain("08:00"); // r2 free until 09:00
    expect(result).toContain("08:30");
    expect(result).not.toContain("08:45"); // r1 busy, r2 busy from 09:00
    expect(result).not.toContain("09:45");
    expect(result).toContain("10:00"); // r1 free again
  });

  it("returns nothing without candidate rooms or doctors", () => {
    expect(starts(context({ rooms: [] }))).toEqual([]);
    expect(starts(context({ doctors: [] }))).toEqual([]);
    expect(
      starts(context({ doctors: [doctor({ workingHours: [] })] })),
    ).toEqual([]);
  });

  it("blocks the pet for the visit itself, not the buffer", () => {
    const ctx = context({
      visitType: { durationMin: 30, bufferMin: 15 },
      petBusy: [range("10:00", "10:30")],
    });
    const result = starts(ctx);
    expect(result).toContain("09:30"); // visit 09:30-10:00, buffer is not the pet's
    expect(result).not.toContain("09:45");
    expect(result).toContain("10:30");
  });

  it("lists every free doctor per slot, sorted by name", () => {
    const ctx = context({
      doctors: [
        doctor({ id: "d2", displayName: "Dr Zenon" }),
        doctor({
          id: "d1",
          displayName: "Dr Adam",
          busy: [range("08:00", "09:00")],
        }),
      ],
    });
    const slots = computeSlots(ctx, CLIENT);
    expect(slots[0].doctors.map((d) => d.id)).toEqual(["d2"]);
    expect(
      slots
        .find((slot) => slot.startsAt === at("09:00"))!
        .doctors.map((d) => d.id),
    ).toEqual(["d1", "d2"]);
  });

  it("uses the configured grid step", () => {
    const ctx = context({
      settings: { ...context().settings, slotStepMin: 30 },
    });
    expect(starts(ctx)).toEqual([
      "08:00",
      "08:30",
      "09:00",
      "09:30",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
    ]);
  });
});

describe("min notice and booking horizon", () => {
  const now = at("08:50");

  it("applies min notice to clients only", () => {
    expect(starts(context(), { audience: "client", now })).toEqual([
      "11:00",
      "11:15",
      "11:30",
    ]);
  });

  it("lets staff book any future start but not the past", () => {
    expect(starts(context(), { audience: "staff", now })[0]).toBe("09:00");
  });

  it("hides dates beyond the horizon from clients and staff", () => {
    const farNow = at("12:00", "2026-11-14"); // DATE is 60 days later
    expect(starts(context(), { audience: "client", now: farNow })).toHaveLength(
      15,
    );
    const tooFar = at("12:00", "2026-11-13"); // DATE is 61 days later
    expect(starts(context(), { audience: "client", now: tooFar })).toEqual([]);
    expect(starts(context(), { audience: "staff", now: tooFar })).toEqual([]);
  });

  it("computes the window from the clinic-local date", () => {
    const window = bookingWindow(context().settings, {
      audience: "client",
      now: Date.parse("2027-01-12T23:30:00Z"), // already 13 Jan in Warsaw
    });
    expect(window.lastDate).toBe("2027-03-14");
    expect(window.earliestStart).toBe(Date.parse("2027-01-13T01:30:00Z"));
  });
});

describe("DST days", () => {
  const hours = [{ startMin: 8 * 60, endMin: 10 * 60 }];

  it.each([
    ["spring forward", "2027-03-28", "06:00"],
    ["fall back", "2027-10-31", "07:00"],
  ])("%s keeps wall-clock hours (%s)", (_name, date, firstUtc) => {
    const ctx = context({ date, doctors: [doctor({ workingHours: hours })] });
    const slots = computeSlots(ctx, {
      audience: "staff",
      now: at("00:00", date) - 7 * 24 * 3_600_000, // a week before
    });
    expect(slots).toHaveLength(7); // 08:00 ... 09:30
    expect(new Date(slots[0].startsAt).toISOString()).toBe(
      `${date}T${firstUtc}:00.000Z`,
    );
    expect(local(slots[0].startsAt)).toBe("08:00");
    expect(local(slots.at(-1)!.startsAt)).toBe("09:30");
  });

  it("has a 23 h / 25 h grid on DST days", () => {
    expect(gridStarts(context({ date: "2027-03-28" }))).toHaveLength(92);
    expect(gridStarts(context({ date: "2027-10-31" }))).toHaveLength(100);
    expect(gridStarts(context())).toHaveLength(96);
  });
});

describe("checkSlot / freeRoomIds", () => {
  const ctx = context({
    doctors: [doctor(), doctor({ id: "d2", busy: [range("08:00", "09:00")] })],
    rooms: [
      { id: "r1", busy: [range("08:00", "08:30")] },
      { id: "r2", busy: [] },
    ],
    petBusy: [range("11:00", "11:30")],
  });

  it("returns free rooms in context order", () => {
    expect(checkSlot(ctx, at("08:00"), "d1", STAFF)).toEqual({
      ok: true,
      roomIds: ["r2"],
    });
    expect(freeRoomIds(ctx, at("09:00"))).toEqual(["r1", "r2"]);
  });

  it.each([
    ["off the grid", at("08:05"), "d1", "OFF_GRID"],
    ["another day", at("08:00", "2027-01-14"), "d1", "OFF_GRID"],
    ["busy doctor", at("08:30"), "d2", "DOCTOR_UNAVAILABLE"],
    ["unknown doctor", at("08:30"), "nope", "DOCTOR_UNAVAILABLE"],
    ["outside working hours", at("11:45"), "d1", "DOCTOR_UNAVAILABLE"],
    ["busy pet", at("10:45"), "d1", "PET_BUSY"],
  ])("rejects %s", (_name, startsAt, doctorId, reason) => {
    expect(checkSlot(ctx, startsAt, doctorId, STAFF)).toEqual({
      ok: false,
      reason,
    });
  });

  it("rejects a start inside the client's min notice", () => {
    expect(
      checkSlot(ctx, at("09:00"), "d1", {
        audience: "client",
        now: at("08:00"),
      }),
    ).toEqual({ ok: false, reason: "OUTSIDE_WINDOW" });
  });

  it("rejects when no room is free", () => {
    const full = context({
      rooms: [{ id: "r1", busy: [range("08:00", "12:00")] }],
    });
    expect(checkSlot(full, at("09:00"), "d1", STAFF)).toEqual({
      ok: false,
      reason: "NO_ROOM",
    });
  });
});
