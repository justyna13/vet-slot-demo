/** Loads the data for `GET /admin/stats`; see `stats-compute.ts`. */
import { z } from "zod";

import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import {
  addLocalDays,
  localDayBounds,
  parseLocalDate,
  timeOfDayToMinutes,
  type LocalDate,
} from "../time/clinic-time";
import { invalid } from "./shared";
import { computeStats } from "./stats-compute";

export const MAX_STATS_DAYS = 366;

const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
export const statsQuerySchema = z.object({
  /** First clinic-local date, inclusive. */
  from: localDate,
  /** Last clinic-local date, inclusive. */
  to: localDate,
});

export async function getStats(rawQuery: z.input<typeof statsQuerySchema>) {
  const query = statsQuerySchema.parse(rawQuery);
  let from: LocalDate;
  let to: LocalDate;
  try {
    from = parseLocalDate(query.from);
    to = parseLocalDate(query.to);
  } catch {
    throw invalid("from", "Invalid calendar date.");
  }
  if (to < from) throw invalid("to", "`to` must not be before `from`.");
  if (addLocalDays(from, MAX_STATS_DAYS) <= to) {
    throw invalid("to", `The range is limited to ${MAX_STATS_DAYS} days.`);
  }

  const settings = await loadClinicSettings(prisma);
  const zone = settings.timezone;
  const start = new Date(localDayBounds(from, zone).start);
  const end = new Date(localDayBounds(to, zone).end);

  const [appointments, doctors, visitTypes] = await Promise.all([
    prisma.appointment.findMany({
      where: { startsAt: { gte: start, lt: end } },
      select: {
        startsAt: true,
        endsAt: true,
        status: true,
        doctorId: true,
        visitTypeId: true,
      },
    }),
    prisma.doctor.findMany({
      select: {
        id: true,
        displayName: true,
        active: true,
        workingHours: {
          select: { weekday: true, startTime: true, endTime: true },
        },
        timeOff: {
          where: { startsAt: { lt: end }, endsAt: { gt: start } },
          select: { startsAt: true, endsAt: true },
        },
      },
    }),
    prisma.visitType.findMany({ select: { id: true, code: true } }),
  ]);

  return computeStats({
    from,
    to,
    zone,
    appointments,
    doctors: doctors.map((doctor) => ({
      id: doctor.id,
      displayName: doctor.displayName,
      active: doctor.active,
      workingHours: doctor.workingHours.map((h) => ({
        weekday: h.weekday,
        startMin: timeOfDayToMinutes(h.startTime),
        endMin: timeOfDayToMinutes(h.endTime),
      })),
      timeOff: doctor.timeOff.map((t) => ({
        start: t.startsAt.getTime(),
        end: t.endsAt.getTime(),
      })),
    })),
    visitTypeCodes: new Map(visitTypes.map((v) => [v.id, v.code])),
  });
}
