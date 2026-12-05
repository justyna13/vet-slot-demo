/**
 * Loads everything the availability algorithm needs for one clinic-local
 * date (plan 7.2, steps 1-4). Accepts a transaction client so booking can
 * re-check availability inside its own transaction.
 */
import type { Prisma } from "../../generated/prisma/client";
import { AppointmentStatus } from "../../generated/prisma/enums";
import { ApiError } from "../http/errors";
import {
  isoWeekday,
  localDayBounds,
  parseLocalDate,
  timeOfDayToMinutes,
  InvalidLocalDateError,
} from "../time/clinic-time";
import type { AvailabilityContext } from "./compute";
import type { Interval } from "./intervals";

export type Db = Prisma.TransactionClient;

export const BLOCKING_STATUSES = [
  AppointmentStatus.confirmed,
  AppointmentStatus.completed,
];

export type AvailabilityQuery = {
  visitTypeId: string;
  date: string;
  doctorId?: string;
  petId?: string;
  /** Ignore this appointment's own occupancy (reschedule). */
  excludeAppointmentId?: string;
};

const range = (startsAt: Date, endsAt: Date): Interval => ({
  start: startsAt.getTime(),
  end: endsAt.getTime(),
});

export async function loadClinicSettings(db: Db) {
  const settings = await db.clinicSettings.findUnique({
    where: { id: "singleton" },
  });
  if (!settings) throw new Error("clinic_settings row is missing");
  return settings;
}

export async function loadAvailabilityContext(
  db: Db,
  query: AvailabilityQuery,
): Promise<AvailabilityContext> {
  let date: string;
  try {
    date = parseLocalDate(query.date);
  } catch (error) {
    if (error instanceof InvalidLocalDateError) {
      throw new ApiError(400, "VALIDATION_ERROR", error.message);
    }
    throw error;
  }

  const [settings, visitType] = await Promise.all([
    loadClinicSettings(db),
    db.visitType.findFirst({ where: { id: query.visitTypeId, active: true } }),
  ]);
  if (!visitType) {
    throw new ApiError(404, "NOT_FOUND", "Visit type not found.");
  }

  const day = localDayBounds(date, settings.timezone);
  const dayStart = new Date(day.start);
  const dayEnd = new Date(day.end);
  const overlapsDay = {
    startsAt: { lt: dayEnd },
    endsAt: { gt: dayStart },
  };

  const [doctors, rooms] = await Promise.all([
    db.doctor.findMany({
      where: {
        active: true,
        ...(query.doctorId ? { id: query.doctorId } : {}),
        ...(visitType.requiredSpecializationId
          ? {
              specializations: {
                some: { specializationId: visitType.requiredSpecializationId },
              },
            }
          : {}),
      },
      include: {
        workingHours: { where: { weekday: isoWeekday(date) } },
        timeOff: { where: overlapsDay },
      },
      orderBy: { id: "asc" },
    }),
    db.room.findMany({
      where: { active: true, type: visitType.roomType },
      include: { blocks: { where: overlapsDay } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
  ]);

  const doctorIds = doctors.map((doctor) => doctor.id);
  const roomIds = rooms.map((room) => room.id);
  const appointments = await db.appointment.findMany({
    where: {
      status: { in: BLOCKING_STATUSES },
      startsAt: { lt: dayEnd },
      occupiedUntil: { gt: dayStart },
      ...(query.excludeAppointmentId
        ? { id: { not: query.excludeAppointmentId } }
        : {}),
      OR: [
        { doctorId: { in: doctorIds } },
        { roomId: { in: roomIds } },
        ...(query.petId ? [{ petId: query.petId }] : []),
      ],
    },
    select: {
      doctorId: true,
      roomId: true,
      petId: true,
      startsAt: true,
      endsAt: true,
      occupiedUntil: true,
    },
  });

  return {
    date,
    settings: {
      timezone: settings.timezone,
      slotStepMin: settings.slotStepMin,
      minNoticeMin: settings.minNoticeMin,
      bookingHorizonDays: settings.bookingHorizonDays,
    },
    visitType: {
      durationMin: visitType.durationMin,
      bufferMin: visitType.bufferMin,
    },
    doctors: doctors.map((doctor) => ({
      id: doctor.id,
      displayName: doctor.displayName,
      workingHours: doctor.workingHours.map((hours) => ({
        startMin: timeOfDayToMinutes(hours.startTime),
        endMin: timeOfDayToMinutes(hours.endTime),
      })),
      timeOff: doctor.timeOff.map((off) => range(off.startsAt, off.endsAt)),
      busy: appointments
        .filter((appointment) => appointment.doctorId === doctor.id)
        .map((appointment) =>
          range(appointment.startsAt, appointment.occupiedUntil),
        ),
    })),
    rooms: rooms.map((room) => ({
      id: room.id,
      busy: [
        ...room.blocks.map((block) => range(block.startsAt, block.endsAt)),
        ...appointments
          .filter((appointment) => appointment.roomId === room.id)
          .map((appointment) =>
            range(appointment.startsAt, appointment.occupiedUntil),
          ),
      ],
    })),
    petBusy: query.petId
      ? appointments
          .filter((appointment) => appointment.petId === query.petId)
          .map((appointment) => range(appointment.startsAt, appointment.endsAt))
      : [],
  };
}
