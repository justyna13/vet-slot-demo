import { DateTime } from "luxon";

/** Whole years, or months below one year, at `now` in the clinic zone. */
export function petAge(
  birthDate: string,
  now: Date,
  zone = "Europe/Warsaw",
): { years: number } | { months: number } {
  const born = DateTime.fromISO(birthDate, { zone });
  const today = DateTime.fromJSDate(now).setZone(zone).startOf("day");
  const { years, months } = today.diff(born, ["years", "months"]);
  const wholeYears = Math.floor(years);
  return wholeYears >= 1
    ? { years: wholeYears }
    : { months: Math.max(0, Math.floor(months)) };
}
