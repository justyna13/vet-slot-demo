/**
 * Shared persistence helpers for appointment services: room fallback with
 * savepoints, optimistic locking, events and DTOs.
 */
import type { Appointment, Prisma } from "../../generated/prisma/client";
import type { AppointmentEventType } from "../../generated/prisma/enums";
import { exclusionConstraintOf } from "../db/errors";
import { conflict, notFound } from "./rules";

export type Tx = Prisma.TransactionClient;

/**
 * READ COMMITTED is enough: the exclusion constraints decide (plan 7.3).
 * Generous waits so that parallel bookings queue for a connection instead
 * of failing with a transaction timeout.
 */
export const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 30_000 };

/**
 * Tries `write(roomId)` for each room in order. A room conflict (23P01 on
 * the room constraint) rolls back to a savepoint and tries the next room;
 * a doctor conflict is `SLOT_TAKEN`, a pet conflict `PET_BUSY` (plan 7.3
 * step 3). PostgreSQL aborts the whole transaction on a failed statement,
 * hence the savepoint per attempt.
 */
export async function writeWithRoomFallback<T>(
  tx: Tx,
  roomIds: readonly string[],
  write: (roomId: string) => Promise<T>,
): Promise<T> {
  for (const roomId of roomIds) {
    await tx.$executeRaw`SAVEPOINT room_attempt`;
    try {
      const result = await write(roomId);
      await tx.$executeRaw`RELEASE SAVEPOINT room_attempt`;
      return result;
    } catch (error) {
      const constraint = exclusionConstraintOf(error);
      if (constraint === null) throw error;
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT room_attempt`;
      if (constraint === "room") continue;
      if (constraint === "pet") {
        throw conflict("PET_BUSY", "The pet already has a visit at this time.");
      }
      throw conflict("SLOT_TAKEN", "The time slot is no longer available.");
    }
  }
  throw conflict("SLOT_TAKEN", "The time slot is no longer available.", {
    reason: "NO_ROOM",
  });
}

/**
 * Optimistic locking: updates only when `version` still matches and bumps
 * it. Throws `404` for a missing row and `409 VERSION_CONFLICT` otherwise.
 */
export async function updateWithVersion(
  tx: Tx,
  id: string,
  version: number,
  data: Prisma.AppointmentUncheckedUpdateManyInput,
): Promise<Appointment> {
  const { count } = await tx.appointment.updateMany({
    where: { id, version },
    data: { ...data, version: { increment: 1 } },
  });
  if (count === 0) {
    const exists = await tx.appointment.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw notFound();
    throw conflict(
      "VERSION_CONFLICT",
      "The appointment was changed by someone else.",
    );
  }
  return tx.appointment.findUniqueOrThrow({ where: { id } });
}

export type AppointmentSnapshot = {
  startsAt: string;
  endsAt: string;
  occupiedUntil: string;
  doctorId: string;
  roomId: string;
  status: string;
};

export function snapshot(appointment: Appointment): AppointmentSnapshot {
  return {
    startsAt: appointment.startsAt.toISOString(),
    endsAt: appointment.endsAt.toISOString(),
    occupiedUntil: appointment.occupiedUntil.toISOString(),
    doctorId: appointment.doctorId,
    roomId: appointment.roomId,
    status: appointment.status,
  };
}

export async function writeEvent(
  tx: Tx,
  event: {
    appointmentId: string;
    actorId: string;
    type: AppointmentEventType;
    before?: Prisma.InputJsonValue;
    after?: Prisma.InputJsonValue;
  },
) {
  await tx.appointmentEvent.create({ data: event });
}

/** E-mail of the client who owns the appointment (reminders go there). */
export async function clientEmail(tx: Tx, clientId: string): Promise<string> {
  const profile = await tx.clientProfile.findUniqueOrThrow({
    where: { id: clientId },
    select: { user: { select: { email: true } } },
  });
  return profile.user.email;
}

export type AppointmentDto = {
  id: string;
  clientId: string;
  petId: string;
  visitTypeId: string;
  doctorId: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  isUrgent: boolean;
  reason: string | null;
  version: number;
  cancelledAt: string | null;
  cancellationReason: string | null;
  /** Staff only. */
  staffNote?: string | null;
};

export function toAppointmentDto(
  appointment: Appointment,
  audience: "client" | "staff",
): AppointmentDto {
  return {
    id: appointment.id,
    clientId: appointment.clientId,
    petId: appointment.petId,
    visitTypeId: appointment.visitTypeId,
    doctorId: appointment.doctorId,
    roomId: appointment.roomId,
    startsAt: appointment.startsAt.toISOString(),
    endsAt: appointment.endsAt.toISOString(),
    status: appointment.status,
    isUrgent: appointment.isUrgent,
    reason: appointment.reason,
    version: appointment.version,
    cancelledAt: appointment.cancelledAt?.toISOString() ?? null,
    cancellationReason: appointment.cancellationReason,
    ...(audience === "staff" ? { staffNote: appointment.staffNote } : {}),
  };
}
