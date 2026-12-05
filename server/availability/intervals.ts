/**
 * Pure interval arithmetic on UTC instants (epoch milliseconds).
 *
 * Every interval is half-open: `[start, end)`. This matches PostgreSQL
 * `tstzrange` defaults used by the exclusion constraints, so two intervals
 * that only touch (`a.end === b.start`) do NOT overlap.
 *
 * Functions that return interval lists always return them normalized:
 * sorted by start, non-empty, non-overlapping, and with touching intervals
 * merged (08:00-12:00 + 12:00-16:00 becomes 08:00-16:00).
 */

export type Interval = { readonly start: number; readonly end: number };

export function interval(start: number, end: number): Interval {
  return { start, end };
}

export function isEmpty(value: Interval): boolean {
  return value.end <= value.start;
}

export function durationMs(value: Interval): number {
  return Math.max(0, value.end - value.start);
}

/** True when the intervals share at least one instant. Touching is not overlapping. */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end && !isEmpty(a) && !isEmpty(b);
}

/** Sorts, drops empty/inverted intervals and merges overlapping or touching ones. */
export function normalize(values: readonly Interval[]): Interval[] {
  const sorted = values
    .filter((value) => !isEmpty(value))
    .toSorted((a, b) => a.start - b.start || a.end - b.end);

  const result: Interval[] = [];
  for (const value of sorted) {
    const last = result.at(-1);
    if (last && value.start <= last.end) {
      if (value.end > last.end) {
        result[result.length - 1] = { start: last.start, end: value.end };
      }
    } else {
      result.push({ start: value.start, end: value.end });
    }
  }
  return result;
}

/** Union of two interval lists. */
export function union(
  a: readonly Interval[],
  b: readonly Interval[],
): Interval[] {
  return normalize([...a, ...b]);
}

/** Parts of `base` not covered by any interval of `cuts`. */
export function subtract(
  base: readonly Interval[],
  cuts: readonly Interval[],
): Interval[] {
  const sortedCuts = normalize(cuts);
  const result: Interval[] = [];

  for (const value of normalize(base)) {
    let cursor = value.start;
    for (const cut of sortedCuts) {
      if (cut.end <= cursor) continue;
      if (cut.start >= value.end) break;
      if (cut.start > cursor) result.push({ start: cursor, end: cut.start });
      cursor = Math.max(cursor, cut.end);
      if (cursor >= value.end) break;
    }
    if (cursor < value.end) result.push({ start: cursor, end: value.end });
  }

  return normalize(result);
}

/** Instants covered by both lists. */
export function intersect(
  a: readonly Interval[],
  b: readonly Interval[],
): Interval[] {
  const left = normalize(a);
  const right = normalize(b);
  const result: Interval[] = [];
  let i = 0;
  let j = 0;

  while (i < left.length && j < right.length) {
    const start = Math.max(left[i].start, right[j].start);
    const end = Math.min(left[i].end, right[j].end);
    if (start < end) result.push({ start, end });
    if (left[i].end < right[j].end) i += 1;
    else j += 1;
  }

  return normalize(result);
}

/**
 * True when `range` lies fully inside ONE interval of the normalized list.
 * Because touching intervals are merged, a range spanning two adjacent
 * working blocks without a gap between them is accepted.
 */
export function containsRange(
  values: readonly Interval[],
  range: Interval,
): boolean {
  if (isEmpty(range)) return false;
  return normalize(values).some(
    (value) => value.start <= range.start && range.end <= value.end,
  );
}

/** True when `range` overlaps any interval of the list. */
export function overlapsAny(
  values: readonly Interval[],
  range: Interval,
): boolean {
  return values.some((value) => overlaps(value, range));
}
