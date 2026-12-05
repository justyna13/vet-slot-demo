/**
 * Statistics for the admin dashboard (`GET /admin/stats`, plan Stage 7),
 * computed without I/O (`stats.ts` loads the data): visits per day, status
 * totals, cancellation and no-show rates, top visit types and doctor
 * occupancy over clinic-local dates.
 *
 * Definitions:
 * - `cancellationRate` = cancelled / all visits in the range.
 * - `noShowRate` = no-shows / visits that took place or should have
 *   (completed + no_show); upcoming confirmed visits are not counted.
 * - Occupancy = booked minutes / available minutes. Available time is an
 *   active doctor's working hours minus time off (an inactive doctor cannot
 *   be booked, so only their visits are listed); booked time is the part of
 *   confirmed, completed and no-show visits inside it (a no-show still
 *   held the slot; urgent visits outside the hours do not count).
 */
import { AppointmentStatus } from "../../generated/prisma/enums";
import {
  durationMs,
  intersect,
  normalize,
  subtract,
  type Interval,
} from "../availability/intervals";
import {
  addLocalDays,
  isoWeekday,
  localDateOf,
  wallClockRangesToUtc,
  type LocalDate,
} from "../time/clinic-time";

const TOP_VISIT_TYPES = 5;
const MINUTE_MS = 60_000;

export type StatsAppointment = {
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  doctorId: string;
  visitTypeId: string;
};

export type StatsDoctor = {
  id: string;
  displayName: string;
  active: boolean;
  workingHours: { weekday: number; startMin: number; endMin: number }[];
  timeOff: Interval[];
};

export type StatsInput = {
  from: LocalDate;
  to: LocalDate;
  zone: string;
  appointments: StatsAppointment[];
  doctors: StatsDoctor[];
  visitTypeCodes: Map<string, string>;
};

const OCCUPYING: AppointmentStatus[] = [
  AppointmentStatus.confirmed,
  AppointmentStatus.completed,
  AppointmentStatus.no_show,
];

const ratio = (part: number, whole: number) =>
  whole === 0 ? null : Math.round((part / whole) * 10_000) / 10_000;

function datesOf(from: LocalDate, to: LocalDate): LocalDate[] {
  const dates: LocalDate[] = [];
  for (let date = from; date <= to; date = addLocalDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

/** Pure computation, unit-tested with known numbers. */
export function computeStats(input: StatsInput) {
  const dates = datesOf(input.from, input.to);
  const count = (status: AppointmentStatus) =>
    input.appointments.filter((a) => a.status === status).length;
  const totals = {
    appointments: input.appointments.length,
    confirmed: count(AppointmentStatus.confirmed),
    completed: count(AppointmentStatus.completed),
    cancelled: count(AppointmentStatus.cancelled),
    noShow: count(AppointmentStatus.no_show),
  };

  const perDay = new Map(
    dates.map((date) => [date, { date, appointments: 0, cancelled: 0 }]),
  );
  const visitTypeCounts = new Map<string, number>();
  for (const appointment of input.appointments) {
    const day = perDay.get(
      localDateOf(appointment.startsAt.getTime(), input.zone),
    );
    if (appointment.status === AppointmentStatus.cancelled) {
      if (day) day.cancelled += 1;
      continue;
    }
    if (day) day.appointments += 1;
    visitTypeCounts.set(
      appointment.visitTypeId,
      (visitTypeCounts.get(appointment.visitTypeId) ?? 0) + 1,
    );
  }

  const doctors = input.doctors
    .map((doctor) => {
      const available = normalize(
        (doctor.active ? dates : []).flatMap((date) => {
          const weekday = isoWeekday(date);
          const working = wallClockRangesToUtc(
            date,
            doctor.workingHours.filter((h) => h.weekday === weekday),
            input.zone,
          );
          return subtract(working, doctor.timeOff);
        }),
      );
      const own = input.appointments.filter((a) => a.doctorId === doctor.id);
      const booked = intersect(
        own
          .filter((a) => OCCUPYING.includes(a.status))
          .map((a) => ({
            start: a.startsAt.getTime(),
            end: a.endsAt.getTime(),
          })),
        available,
      );
      const availableMinutes = sumMinutes(available);
      const bookedMinutes = sumMinutes(booked);
      return {
        id: doctor.id,
        displayName: doctor.displayName,
        appointments: own.filter(
          (a) => a.status !== AppointmentStatus.cancelled,
        ).length,
        bookedMinutes,
        availableMinutes,
        occupancyRate: ratio(bookedMinutes, availableMinutes),
      };
    })
    .filter((doctor) => doctor.availableMinutes > 0 || doctor.appointments > 0)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const bookedMinutes = doctors.reduce((sum, d) => sum + d.bookedMinutes, 0);
  const availableMinutes = doctors.reduce(
    (sum, d) => sum + d.availableMinutes,
    0,
  );

  return {
    from: input.from,
    to: input.to,
    totals,
    cancellationRate: ratio(totals.cancelled, totals.appointments),
    noShowRate: ratio(totals.noShow, totals.completed + totals.noShow),
    occupancy: {
      bookedMinutes,
      availableMinutes,
      rate: ratio(bookedMinutes, availableMinutes),
    },
    doctors,
    topVisitTypes: [...visitTypeCounts]
      .map(([visitTypeId, appointments]) => ({
        visitTypeId,
        code: input.visitTypeCodes.get(visitTypeId) ?? visitTypeId,
        appointments,
      }))
      .sort(
        (a, b) =>
          b.appointments - a.appointments || a.code.localeCompare(b.code),
      )
      .slice(0, TOP_VISIT_TYPES),
    perDay: [...perDay.values()],
  };
}

function sumMinutes(intervals: readonly Interval[]) {
  return Math.round(
    intervals.reduce((sum, i) => sum + durationMs(i), 0) / MINUTE_MS,
  );
}
