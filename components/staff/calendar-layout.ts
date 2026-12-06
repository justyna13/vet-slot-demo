/**
 * Pure layout helpers of the reception day view: clinic-time minutes and
 * side-by-side lanes for overlapping visits in one column.
 */
import { DateTime } from "luxon";

import { CLINIC_TIME_ZONE } from "@/lib/clinic";

/** Minutes since clinic midnight; correct on DST days. */
export function clinicMinutes(iso: string): number {
  const time = DateTime.fromISO(iso).setZone(CLINIC_TIME_ZONE);
  const midnight = time.startOf("day");
  return Math.round(time.diff(midnight, "minutes").minutes);
}

/** `[from, to)` of one clinic-local date as ISO instants (23 h or 25 h on DST days). */
export function clinicDayRange(date: string) {
  const start = DateTime.fromISO(date, { zone: CLINIC_TIME_ZONE }).startOf(
    "day",
  );
  return { from: start.toISO()!, to: start.plus({ days: 1 }).toISO()! };
}

export function hhmmToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export type Placed<T> = T & { lane: number; lanes: number };

/**
 * Greedy lanes: each visit takes the first lane that is free at its start;
 * visits that overlap (directly or through others) share a lane count.
 */
export function placeInLanes<T extends { start: number; end: number }>(
  items: T[],
): Placed<T>[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const placed: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const closeCluster = () => {
    for (const item of cluster) item.lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };

  for (const item of sorted) {
    if (item.start >= clusterEnd) closeCluster();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    const entry = { ...item, lane, lanes: 1 };
    cluster.push(entry);
    placed.push(entry);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  closeCluster();
  return placed;
}

/**
 * New start of a dragged visit: the pointer offset in minutes, rounded to
 * the clinic's slot grid (counted from local midnight, as on the server)
 * and kept so the whole visit stays within `[min, max]`.
 */
export function snapStart({
  start,
  duration,
  deltaMinutes,
  step,
  min,
  max,
}: {
  start: number;
  duration: number;
  deltaMinutes: number;
  step: number;
  min: number;
  max: number;
}): number {
  const snapped = Math.round((start + deltaMinutes) / step) * step;
  const first = Math.ceil(min / step) * step;
  const last = Math.floor((max - duration) / step) * step;
  return Math.min(Math.max(snapped, first), Math.max(last, first));
}

/** ISO instant of `minutes` after clinic midnight of `date` (DST-safe). */
export function clinicInstant(date: string, minutes: number): string {
  return DateTime.fromISO(date, { zone: CLINIC_TIME_ZONE })
    .startOf("day")
    .plus({ minutes })
    .toUTC()
    .toISO()!;
}
