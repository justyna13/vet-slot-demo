/** Public clinic information (plan section 8, `GET /clinic`, `GET /visit-types`). */
import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import { formatHhmm as hhmm, timeOfDayToMinutes } from "../time/clinic-time";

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

/** Booking rules shown to visitors (landing page FAQ and steps). */
export async function getPublicBookingRules() {
  const settings = await loadClinicSettings(prisma);
  return {
    cancellationWindowH: settings.cancellationWindowH,
    maxActiveAppointments: settings.maxActiveAppointments,
    bookingHorizonDays: settings.bookingHorizonDays,
    slotStepMin: settings.slotStepMin,
  };
}

/**
 * What the booking wizard offers: active visit types with the active
 * doctors qualified for each (plan 7.2: a required specialization).
 */
export async function listBookingOptions() {
  const [visitTypes, doctors] = await Promise.all([
    prisma.visitType.findMany({
      where: { active: true },
      select: {
        id: true,
        code: true,
        durationMin: true,
        bufferMin: true,
        priceCents: true,
        requiredSpecializationId: true,
      },
      orderBy: { priceCents: "asc" },
    }),
    prisma.doctor.findMany({
      where: { active: true },
      select: {
        id: true,
        displayName: true,
        specializations: { select: { specializationId: true } },
      },
      orderBy: { displayName: "asc" },
    }),
  ]);

  return {
    doctors: doctors.map(({ id, displayName }) => ({ id, displayName })),
    visitTypes: visitTypes.map(({ requiredSpecializationId, ...type }) => ({
      ...type,
      doctorIds: doctors
        .filter(
          (doctor) =>
            !requiredSpecializationId ||
            doctor.specializations.some(
              (s) => s.specializationId === requiredSpecializationId,
            ),
        )
        .map((doctor) => doctor.id),
    })),
  };
}
