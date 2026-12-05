/** Public clinic information (plan section 8, `GET /clinic`, `GET /visit-types`). */
import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import { timeOfDayToMinutes } from "../time/clinic-time";

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * Name, time zone and opening hours. Opening hours per ISO weekday span the
 * earliest start and the latest end of any active doctor's working hours.
 */
export async function getClinicInfo() {
  const [settings, hours] = await Promise.all([
    loadClinicSettings(prisma),
    prisma.workingHours.findMany({
      where: { doctor: { active: true } },
      select: { weekday: true, startTime: true, endTime: true },
    }),
  ]);

  const byWeekday = new Map<number, { opens: number; closes: number }>();
  for (const row of hours) {
    const opens = timeOfDayToMinutes(row.startTime);
    const closes = timeOfDayToMinutes(row.endTime);
    const current = byWeekday.get(row.weekday);
    byWeekday.set(row.weekday, {
      opens: Math.min(current?.opens ?? opens, opens),
      closes: Math.max(current?.closes ?? closes, closes),
    });
  }

  return {
    name: settings.name,
    timezone: settings.timezone,
    openingHours: [...byWeekday]
      .sort(([a], [b]) => a - b)
      .map(([weekday, { opens, closes }]) => ({
        weekday,
        opensAt: hhmm(opens),
        closesAt: hhmm(closes),
      })),
  };
}

export async function listActiveVisitTypes() {
  return prisma.visitType.findMany({
    where: { active: true },
    select: { id: true, code: true, durationMin: true, priceCents: true },
    orderBy: { code: "asc" },
  });
}
