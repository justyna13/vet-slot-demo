/**
 * Pure availability algorithm (plan 7.2, steps 3-7). The loader
 * (`load.ts`) turns database rows into an `AvailabilityContext`; nothing
 * here touches the database, so every rule is unit-testable.
 */
import {
  addLocalDays,
  localDateOf,
  localDayBounds,
  wallClockRangesToUtc,
  type LocalDate,
  type WallClockRange,
} from "../time/clinic-time";
import {
  containsRange,
  overlapsAny,
  subtract,
  type Interval,
} from "./intervals";

const MINUTE_MS = 60_000;

export type Audience = "client" | "staff";

export type AvailabilitySettings = {
  timezone: string;
  slotStepMin: number;
  minNoticeMin: number;
  bookingHorizonDays: number;
};

export type DoctorSchedule = {
  id: string;
  displayName: string;
  /** Wall-clock working ranges for the weekday of `date`. */
  workingHours: WallClockRange[];
  timeOff: Interval[];
  /** Blocking appointments of the doctor: `[starts_at, occupied_until)`. */
  busy: Interval[];
};

export type RoomSchedule = {
  id: string;
  /** Room blocks and blocking appointments: `[starts_at, occupied_until)`. */
  busy: Interval[];
};

export type AvailabilityContext = {
  date: LocalDate;
  settings: AvailabilitySettings;
  visitType: { durationMin: number; bufferMin: number };
  /** Candidate doctors (active, with the required specialization). */
  doctors: DoctorSchedule[];
  /** Candidate rooms (active, of the visit type's room type), in booking order. */
  rooms: RoomSchedule[];
  /** Blocking appointments of the pet: `[starts_at, ends_at)`. Empty without a pet. */
  petBusy: Interval[];
};

export type Slot = {
  startsAt: number;
  endsAt: number;
  doctors: { id: string; displayName: string }[];
};

export type BookingPolicy = { now: number; audience: Audience };

/** `[startsAt, occupied_until)` - what the doctor and the room are blocked for. */
export function occupiedRange(
  context: AvailabilityContext,
  startsAt: number,
): Interval {
  const { durationMin, bufferMin } = context.visitType;
  return {
    start: startsAt,
    end: startsAt + (durationMin + bufferMin) * MINUTE_MS,
  };
}

/** `[startsAt, ends_at)` - the visit itself (what the pet is blocked for). */
export function visitRange(
  context: AvailabilityContext,
  startsAt: number,
): Interval {
  return {
    start: startsAt,
    end: startsAt + context.visitType.durationMin * MINUTE_MS,
  };
}

export function doctorFreeIntervals(
  context: AvailabilityContext,
  doctor: DoctorSchedule,
): Interval[] {
  const working = wallClockRangesToUtc(
    context.date,
    doctor.workingHours,
    context.settings.timezone,
  );
  return subtract(working, [...doctor.timeOff, ...doctor.busy]);
}

export function roomFreeIntervals(
  context: AvailabilityContext,
  room: RoomSchedule,
): Interval[] {
  const day = localDayBounds(context.date, context.settings.timezone);
  return subtract([day], room.busy);
}

/** Rooms free for the whole occupied range, in the context's room order. */
export function freeRoomIds(
  context: AvailabilityContext,
  startsAt: number,
): string[] {
  const range = occupiedRange(context, startsAt);
  return context.rooms
    .filter((room) => containsRange(roomFreeIntervals(context, room), range))
    .map((room) => room.id);
}

/**
 * Earliest allowed start and last allowed local date for an audience.
 * Clients: `now + min_notice` and `today + booking_horizon_days`.
 * Staff: may book right up to now and beyond the horizon, never in the past.
 */
export function bookingWindow(
  settings: AvailabilitySettings,
  policy: BookingPolicy,
): { earliestStart: number; lastDate: LocalDate | null } {
  if (policy.audience === "staff") {
    return { earliestStart: policy.now, lastDate: null };
  }
  return {
    earliestStart: policy.now + settings.minNoticeMin * MINUTE_MS,
    lastDate: addLocalDays(
      localDateOf(policy.now, settings.timezone),
      settings.bookingHorizonDays,
    ),
  };
}

/** Slot starts of the date's grid: every `slot_step_min` from local midnight. */
export function gridStarts(context: AvailabilityContext): number[] {
  const day = localDayBounds(context.date, context.settings.timezone);
  const step = context.settings.slotStepMin * MINUTE_MS;
  const starts: number[] = [];
  for (let start = day.start; start < day.end; start += step) {
    starts.push(start);
  }
  return starts;
}

function isOnGrid(context: AvailabilityContext, startsAt: number): boolean {
  const day = localDayBounds(context.date, context.settings.timezone);
  const step = context.settings.slotStepMin * MINUTE_MS;
  return (
    startsAt >= day.start &&
    startsAt < day.end &&
    (startsAt - day.start) % step === 0
  );
}

function isWithinWindow(
  context: AvailabilityContext,
  startsAt: number,
  policy: BookingPolicy,
): boolean {
  const window = bookingWindow(context.settings, policy);
  if (startsAt < window.earliestStart) return false;
  return (
    window.lastDate === null ||
    localDateOf(startsAt, context.settings.timezone) <= window.lastDate
  );
}

/** All bookable slots of the date with the doctors free for each. */
export function computeSlots(
  context: AvailabilityContext,
  policy: BookingPolicy,
): Slot[] {
  const doctors = context.doctors
    .map((doctor) => ({
      doctor,
      free: doctorFreeIntervals(context, doctor),
    }))
    .filter(({ free }) => free.length > 0)
    .toSorted(
      (a, b) =>
        a.doctor.displayName.localeCompare(b.doctor.displayName, "pl") ||
        a.doctor.id.localeCompare(b.doctor.id),
    );
  if (doctors.length === 0 || context.rooms.length === 0) return [];

  const rooms = context.rooms.map((room) => roomFreeIntervals(context, room));
  const slots: Slot[] = [];

  for (const startsAt of gridStarts(context)) {
    if (!isWithinWindow(context, startsAt, policy)) continue;
    const occupied = occupiedRange(context, startsAt);
    if (overlapsAny(context.petBusy, visitRange(context, startsAt))) continue;
    if (!rooms.some((free) => containsRange(free, occupied))) continue;

    const freeDoctors = doctors
      .filter(({ free }) => containsRange(free, occupied))
      .map(({ doctor }) => ({
        id: doctor.id,
        displayName: doctor.displayName,
      }));
    if (freeDoctors.length > 0) {
      slots.push({
        startsAt,
        endsAt: visitRange(context, startsAt).end,
        doctors: freeDoctors,
      });
    }
  }

  return slots;
}

export type SlotCheck =
  | { ok: true; roomIds: string[] }
  | {
      ok: false;
      reason:
        | "OFF_GRID"
        | "OUTSIDE_WINDOW"
        | "DOCTOR_UNAVAILABLE"
        | "PET_BUSY"
        | "NO_ROOM";
    };

/**
 * Checks one requested start for one doctor (used by booking and
 * reschedule) and returns the free rooms in booking order.
 */
export function checkSlot(
  context: AvailabilityContext,
  startsAt: number,
  doctorId: string,
  policy: BookingPolicy,
): SlotCheck {
  if (!isOnGrid(context, startsAt)) return { ok: false, reason: "OFF_GRID" };
  if (!isWithinWindow(context, startsAt, policy)) {
    return { ok: false, reason: "OUTSIDE_WINDOW" };
  }
  const doctor = context.doctors.find((candidate) => candidate.id === doctorId);
  if (
    !doctor ||
    !containsRange(
      doctorFreeIntervals(context, doctor),
      occupiedRange(context, startsAt),
    )
  ) {
    return { ok: false, reason: "DOCTOR_UNAVAILABLE" };
  }
  if (overlapsAny(context.petBusy, visitRange(context, startsAt))) {
    return { ok: false, reason: "PET_BUSY" };
  }
  const roomIds = freeRoomIds(context, startsAt);
  return roomIds.length > 0
    ? { ok: true, roomIds }
    : { ok: false, reason: "NO_ROOM" };
}
