/**
 * Urgent visits (plan 7.6). Reception picks the doctor and the time; the
 * service lists blocking visits that conflict (doctor or room) as
 * `409 CONFLICTS_PRESENT`. Reception moves or cancels them with the normal
 * services and tries again. The database constraints are never bypassed.
 *
 * Unlike normal bookings, urgent visits ignore the slot grid, working
 * hours, min notice and horizon. Doctor time off, room blocks and the
 * pet's other visits still apply.
 */
import {
  AppointmentEventType,
  AppointmentStatus,
} from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import {
  occupiedRange,
  roomFreeIntervals,
  visitRange,
} from "../availability/compute";
import { containsRange, overlapsAny } from "../availability/intervals";
import {
  BLOCKING_STATUSES,
  loadAvailabilityContext,
  loadClinicSettings,
} from "../availability/load";
import { prisma } from "../db/prisma";
import { transactionWithRetry } from "../db/transaction";
import { ApiError } from "../http/errors";
import { enqueueBookingReminders } from "../reminders/schedule";
import { localDateOf, localDayBounds } from "../time/clinic-time";
import { loadBookablePet, type ServiceOptions } from "./book";
import { conflict, isStaff, type Actor } from "./rules";
import {
  urgentAppointmentSchema,
  type UrgentAppointmentInput,
} from "./schemas";
import {
  TRANSACTION_OPTIONS,
  clientEmail,
  snapshot,
  toAppointmentDto,
  writeEvent,
  writeWithRoomFallback,
  type AppointmentDto,
} from "./store";

export type UrgentConflict = {
  id: string;
  kind: "doctor" | "room";
  startsAt: string;
  endsAt: string;
  occupiedUntil: string;
  doctorId: string;
  roomId: string;
  petId: string;
  version: number;
};

export async function createUrgentAppointment(
  rawInput: UrgentAppointmentInput,
  actor: Actor,
  options: ServiceOptions = {},
): Promise<AppointmentDto> {
  if (!isStaff(actor)) throw new ApiError(403, "FORBIDDEN");
  const input = urgentAppointmentSchema.parse(rawInput);
  const now = options.now ?? new Date();
  const pet = await loadBookablePet(prisma, input.petId, actor);

  const appointment = await transactionWithRetry(async (tx) => {
    const settings = await loadClinicSettings(tx);
    const zone = settings.timezone;
    const startsAt = input.startsAt.getTime();
    if (
      startsAt < localDayBounds(localDateOf(now.getTime(), zone), zone).start
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Urgent visits cannot be in the past.",
        {
          reason: "IN_THE_PAST",
        },
      );
    }

    const context = await loadAvailabilityContext(tx, {
      visitTypeId: input.visitTypeId,
      date: localDateOf(startsAt, zone),
      doctorId: input.doctorId,
      petId: pet.id,
    });
    const doctor = context.doctors[0];
    if (!doctor) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "The doctor cannot perform this visit type.",
        { reason: "DOCTOR_NOT_ELIGIBLE" },
      );
    }

    const occupied = occupiedRange(context, startsAt);
    if (overlapsAny(doctor.timeOff, occupied)) {
      throw conflict("SLOT_TAKEN", "The doctor is not available.", {
        reason: "DOCTOR_TIME_OFF",
      });
    }
    if (overlapsAny(context.petBusy, visitRange(context, startsAt))) {
      throw conflict("PET_BUSY", "The pet already has a visit at this time.");
    }

    const candidateRoomIds = context.rooms.map((room) => room.id);
    const blocking = await tx.appointment.findMany({
      where: {
        status: { in: BLOCKING_STATUSES },
        startsAt: { lt: new Date(occupied.end) },
        occupiedUntil: { gt: new Date(occupied.start) },
        OR: [{ doctorId: doctor.id }, { roomId: { in: candidateRoomIds } }],
      },
      orderBy: { startsAt: "asc" },
    });
    const freeRoomIds = context.rooms
      .filter((room) =>
        containsRange(roomFreeIntervals(context, room), occupied),
      )
      .map((room) => room.id);

    const conflicts: UrgentConflict[] = blocking
      .map((visit) => ({
        visit,
        kind: (visit.doctorId === doctor.id ? "doctor" : "room") as
          "doctor" | "room",
      }))
      .filter(({ kind }) => kind === "doctor" || freeRoomIds.length === 0)
      .map(({ visit, kind }) => ({
        id: visit.id,
        kind,
        startsAt: visit.startsAt.toISOString(),
        endsAt: visit.endsAt.toISOString(),
        occupiedUntil: visit.occupiedUntil.toISOString(),
        doctorId: visit.doctorId,
        roomId: visit.roomId,
        petId: visit.petId,
        version: visit.version,
      }));
    if (conflicts.length > 0) {
      throw conflict(
        "CONFLICTS_PRESENT",
        "Existing visits must be moved or cancelled first.",
        { conflicts },
      );
    }

    const { durationMin, bufferMin } = context.visitType;
    const endsAt = new Date(startsAt + durationMin * 60_000);
    const created = await writeWithRoomFallback(tx, freeRoomIds, (roomId) =>
      tx.appointment.create({
        data: {
          clientId: pet.clientId,
          petId: pet.id,
          visitTypeId: input.visitTypeId,
          doctorId: doctor.id,
          roomId,
          startsAt: input.startsAt,
          endsAt,
          occupiedUntil: new Date(endsAt.getTime() + bufferMin * 60_000),
          status: AppointmentStatus.confirmed,
          isUrgent: true,
          reason: input.reason || null,
          createdById: actor.userId,
        },
      }),
    );

    await writeEvent(tx, {
      appointmentId: created.id,
      actorId: actor.userId,
      type: AppointmentEventType.created,
      after: { ...snapshot(created), isUrgent: true },
    });
    await enqueueBookingReminders(
      tx,
      {
        appointmentId: created.id,
        startsAt: created.startsAt,
        toEmail: await clientEmail(tx, created.clientId),
      },
      zone,
      now,
    );
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "appointment.urgent_created",
      entity: "appointments",
      entityId: created.id,
      metadata: { roomId: created.roomId },
    });
    return created;
  }, TRANSACTION_OPTIONS);

  return toAppointmentDto(appointment, "staff");
}
