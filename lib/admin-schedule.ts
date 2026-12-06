import { DateTime } from "luxon";
import type { z } from "zod";

import { CLINIC_TIME_ZONE } from "./clinic";
import type { rangeFormSchema } from "./schemas/admin";

type RangeForm = z.output<typeof rangeFormSchema>;

/**
 * Instants of a time-off or room-block form, read as clinic wall-clock time
 * whatever the browser's zone. Whole days run from midnight of the first
 * day to midnight after the last one, so DST days keep their real length.
 * Returns null when a value does not form a valid instant.
 */
export function rangeToInstants(
  values: Pick<
    RangeForm,
    "allDay" | "startDate" | "startTime" | "endDate" | "endTime"
  >,
  zone = CLINIC_TIME_ZONE,
): { startsAt: string; endsAt: string } | null {
  const start = DateTime.fromISO(
    `${values.startDate}T${values.allDay ? "00:00" : values.startTime}`,
    { zone },
  );
  const end = values.allDay
    ? DateTime.fromISO(values.endDate, { zone }).plus({ days: 1 })
    : DateTime.fromISO(`${values.endDate}T${values.endTime}`, { zone });
  if (!start.isValid || !end.isValid) return null;
  return { startsAt: start.toUTC().toISO()!, endsAt: end.toUTC().toISO()! };
}

/** The reverse of `rangeToInstants`, to fill the edit form. */
export function instantsToRange(
  startsAt: string,
  endsAt: string,
  zone = CLINIC_TIME_ZONE,
) {
  const start = DateTime.fromISO(startsAt, { zone });
  const end = DateTime.fromISO(endsAt, { zone });
  const allDay = isWholeDays(startsAt, endsAt, zone);
  const lastDay = allDay ? end.minus({ days: 1 }) : end;
  return {
    allDay,
    startDate: start.toISODate()!,
    startTime: start.toFormat("HH:mm"),
    endDate: lastDay.toISODate()!,
    endTime: allDay ? "00:00" : end.toFormat("HH:mm"),
  };
}

/** True when both ends fall on clinic midnight. */
export function isWholeDays(
  startsAt: string,
  endsAt: string,
  zone = CLINIC_TIME_ZONE,
) {
  const midnight = (iso: string) => {
    const value = DateTime.fromISO(iso, { zone });
    return value.equals(value.startOf("day"));
  };
  return midnight(startsAt) && midnight(endsAt);
}

/** The last day of a whole-day range (its end is the next midnight). */
export function lastDayOf(endsAt: string, zone = CLINIC_TIME_ZONE) {
  return DateTime.fromISO(endsAt, { zone }).minus({ days: 1 }).toJSDate();
}

/**
 * A day of a Monday-based reference week, to name ISO weekdays with the
 * date formatter (format it with `timeZone: "UTC"`).
 */
export function weekdayDate(weekday: number) {
  return new Date(Date.UTC(2024, 0, weekday, 12));
}
