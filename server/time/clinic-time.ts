/**
 * Clinic-local calendar and wall-clock helpers.
 *
 * The time zone is always a parameter (it comes from
 * `clinic_settings.timezone`). Instants are epoch milliseconds in UTC;
 * calendar dates are clinic-local `YYYY-MM-DD` strings; times of day are
 * minutes after local midnight (0-1440).
 *
 * DST policy (see ADR-009):
 * - A wall-clock time that does not exist (spring-forward gap, e.g. 02:30
 *   on the last Sunday of March in Warsaw) resolves to the first instant
 *   after the gap (03:00 local).
 * - A wall-clock time that occurs twice (fall-back, e.g. 02:30 on the last
 *   Sunday of October in Warsaw) resolves to its EARLIER occurrence.
 */
import { DateTime, IANAZone } from "luxon";

import { normalize, type Interval } from "../availability/intervals";

export type LocalDate = string;

const MINUTE_MS = 60_000;
const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export class InvalidTimeZoneError extends Error {
  constructor(zone: string) {
    super(`Invalid IANA time zone: ${zone}`);
    this.name = "InvalidTimeZoneError";
  }
}

export class InvalidLocalDateError extends Error {
  constructor(value: string) {
    super(`Invalid local date (expected YYYY-MM-DD): ${value}`);
    this.name = "InvalidLocalDateError";
  }
}

function zoneOf(name: string): IANAZone {
  if (!IANAZone.isValidZone(name)) throw new InvalidTimeZoneError(name);
  return IANAZone.create(name);
}

function calendarDate(value: string): DateTime {
  const parsed = LOCAL_DATE_PATTERN.test(value)
    ? DateTime.fromISO(value, { zone: "utc" })
    : null;
  if (!parsed?.isValid) throw new InvalidLocalDateError(value);
  return parsed;
}

export function assertTimeZone(zone: string): void {
  zoneOf(zone);
}

/** Validates a strict `YYYY-MM-DD` calendar date (rejects e.g. 2026-02-30). */
export function parseLocalDate(value: string): LocalDate {
  calendarDate(value);
  return value;
}

/** ISO weekday of a calendar date: 1 = Monday ... 7 = Sunday. */
export function isoWeekday(date: LocalDate): number {
  return calendarDate(date).weekday;
}

/** Calendar-day arithmetic (not 24 h multiples). */
export function addLocalDays(date: LocalDate, days: number): LocalDate {
  return calendarDate(date).plus({ days }).toISODate()!;
}

/** Clinic-local calendar date of a UTC instant. */
export function localDateOf(instant: number, zone: string): LocalDate {
  return DateTime.fromMillis(instant, { zone: zoneOf(zone) }).toISODate()!;
}

/**
 * Converts a clinic-local wall-clock time on a given date to a UTC instant.
 * `minutesOfDay` may be 1440, meaning midnight at the end of the day.
 */
export function localTimeToUtc(
  date: LocalDate,
  minutesOfDay: number,
  zone: string,
): number {
  if (
    !Number.isInteger(minutesOfDay) ||
    minutesOfDay < 0 ||
    minutesOfDay > 1440
  ) {
    throw new RangeError(`minutesOfDay out of range: ${minutesOfDay}`);
  }
  const tz = zoneOf(zone);
  const day = calendarDate(date);
  // The wall-clock time written as if it were UTC.
  const wall = day.toMillis() + minutesOfDay * MINUTE_MS;

  // Real zones change their offset at most once within +-36 h.
  const offsets = [
    ...new Set([
      tz.offset(wall - 36 * 60 * MINUTE_MS),
      tz.offset(wall + 36 * 60 * MINUTE_MS),
    ]),
  ];
  const candidates = offsets.map((offset) => wall - offset * MINUTE_MS);
  const valid = candidates.filter(
    (instant, i) => tz.offset(instant) === offsets[i],
  );
  if (valid.length > 0) return Math.min(...valid);

  // Spring-forward gap: find the first minute after the offset change.
  let low = Math.min(...candidates);
  let high = Math.max(...candidates);
  const offsetAfter = tz.offset(high);
  while (high - low > MINUTE_MS) {
    const mid = low + Math.floor((high - low) / (2 * MINUTE_MS)) * MINUTE_MS;
    if (tz.offset(mid) === offsetAfter) high = mid;
    else low = mid;
  }
  return high;
}

/** UTC range of a clinic-local calendar day; 23 h or 25 h on DST days. */
export function localDayBounds(date: LocalDate, zone: string): Interval {
  return {
    start: localTimeToUtc(date, 0, zone),
    end: localTimeToUtc(addLocalDays(date, 1), 0, zone),
  };
}

/**
 * Minutes after midnight of a PostgreSQL `time` column read by Prisma
 * (a Date on 1970-01-01 UTC). Uses UTC getters so the server's own time
 * zone never matters. Seconds are ignored (`time(0)` columns, minute grid).
 */
export function timeOfDayToMinutes(value: Date): number {
  return value.getUTCHours() * 60 + value.getUTCMinutes();
}

/** Inverse of `timeOfDayToMinutes`, for writing `time` columns. */
export function minutesToTimeOfDay(minutes: number): Date {
  return new Date(Date.UTC(1970, 0, 1, 0, minutes));
}

/** Minutes after midnight as `HH:MM`. */
export function formatHhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  return `${String(h).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** `HH:MM` (00:00-23:59) as minutes after midnight. */
export function parseHhmm(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new RangeError(`Invalid time of day: ${value}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export type WallClockRange = { startMin: number; endMin: number };

/**
 * UTC working intervals of one clinic-local date from wall-clock ranges
 * (already filtered to that date's weekday). The result is normalized, so
 * adjacent ranges without a break merge into one interval.
 */
export function wallClockRangesToUtc(
  date: LocalDate,
  ranges: readonly WallClockRange[],
  zone: string,
): Interval[] {
  return normalize(
    ranges.map((range) => ({
      start: localTimeToUtc(date, range.startMin, zone),
      end: localTimeToUtc(date, range.endMin, zone),
    })),
  );
}
