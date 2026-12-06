/**
 * The first day after `date` with free times, or `undefined` while that is
 * not known yet. Days load in parallel and finish in any order, so a later
 * day only counts once every day before it has loaded and is empty;
 * otherwise a quick Saturday response would win over a slow Monday.
 *
 * @param slotCounts free times per day of `days`, `undefined` while loading
 *   (or failed: then no day is chosen automatically)
 */
export function firstFreeDayAfter(
  date: string,
  days: readonly string[],
  slotCounts: readonly (number | undefined)[],
): string | undefined {
  for (const [index, day] of days.entries()) {
    if (day <= date) continue;
    const count = slotCounts[index];
    if (count === undefined) return undefined;
    if (count > 0) return day;
  }
  return undefined;
}
