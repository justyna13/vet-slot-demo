/**
 * Booking transaction (plan 7.3). Visits are `confirmed` immediately.
 */
import {
  AppointmentEventType,
  AppointmentStatus,
} from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import { checkSlot } from "../availability/compute";
import {
  loadAvailabilityContext,
  loadClinicSettings,
} from "../availability/load";
import { prisma } from "../db/prisma";
import { transactionWithRetry } from "../db/transaction";
import { enqueueBookingReminders } from "../reminders/schedule";
import { localDateOf } from "../time/clinic-time";
import {
  assertBelowBookingLimit,
  assertClientMayBook,
  isStaff,
  notFound,
  slotCheckError,
  type Actor,
} from "./rules";
import { bookAppointmentSchema, type BookAppointmentInput } from "./schemas";
import {
  TRANSACTION_OPTIONS,
  clientEmail,
  snapshot,
  toAppointmentDto,
  writeEvent,
  writeWithRoomFallback,
  type AppointmentDto,
  type Tx,
} from "./store";

export type ServiceOptions = { now?: Date };

/** Loads the pet and checks the actor may book for it (clients: own pets only). */
export async function loadBookablePet(db: Tx, petId: string, actor: Actor) {
  const pet = await db.pet.findFirst({
    where: {
      id: petId,
      deletedAt: null,
      client: { anonymizedAt: null },
      ...(isStaff(actor) ? {} : { clientId: actor.clientId ?? "" }),
    },
    include: {
      client: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
          user: { select: { email: true, emailVerified: true } },
        },
      },
    },
  });
  if (!pet) throw notFound("Pet");
  return pet;
}

/** Plan 7.3: a client may hold at most `max_active_appointments` future visits. */
async function assertClientBookingLimit(
  tx: Tx,
  clientId: string,
  maxActive: number,
  now: Date,
) {
  // Serializes concurrent bookings of one client so the limit cannot be
  // exceeded by a race (released at commit/rollback).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-limit:${clientId}`}))`;
  const active = await tx.appointment.count({
    where: {
      clientId,
      status: AppointmentStatus.confirmed,
      startsAt: { gt: now },
    },
  });
  assertBelowBookingLimit(active, maxActive);
}

export async function bookAppointment(
  rawInput: BookAppointmentInput,
  actor: Actor,
  options: ServiceOptions = {},
): Promise<AppointmentDto> {
  const input = bookAppointmentSchema.parse(rawInput);
  const now = options.now ?? new Date();
  const audience = isStaff(actor) ? "staff" : "client";

  const pet = await loadBookablePet(prisma, input.petId, actor);
  if (!isStaff(actor)) {
    assertClientMayBook({
      emailVerified: pet.client.user.emailVerified,
      firstName: pet.client.firstName,
      lastName: pet.client.lastName,
      phone: pet.client.phone,
    });
  }

  const appointment = await transactionWithRetry(async (tx) => {
    const settings = await loadClinicSettings(tx);
    if (!isStaff(actor)) {
      await assertClientBookingLimit(
        tx,
        pet.clientId,
        settings.maxActiveAppointments,
        now,
      );
    }

    const context = await loadAvailabilityContext(tx, {
      visitTypeId: input.visitTypeId,
      date: localDateOf(input.startsAt.getTime(), settings.timezone),
      doctorId: input.doctorId,
      petId: pet.id,
    });
    const check = checkSlot(context, input.startsAt.getTime(), input.doctorId, {
      audience,
      now: now.getTime(),
    });
    if (!check.ok) throw slotCheckError(check);

    const { durationMin, bufferMin } = context.visitType;
    const endsAt = new Date(input.startsAt.getTime() + durationMin * 60_000);
    const occupiedUntil = new Date(endsAt.getTime() + bufferMin * 60_000);

    const created = await writeWithRoomFallback(tx, check.roomIds, (roomId) =>
      tx.appointment.create({
        data: {
          clientId: pet.clientId,
          petId: pet.id,
          visitTypeId: input.visitTypeId,
          doctorId: input.doctorId,
          roomId,
          startsAt: input.startsAt,
          endsAt,
          occupiedUntil,
          status: AppointmentStatus.confirmed,
          reason: input.reason || null,
          createdById: actor.userId,
        },
      }),
    );

    await writeEvent(tx, {
      appointmentId: created.id,
      actorId: actor.userId,
      type: AppointmentEventType.created,
      after: snapshot(created),
    });
    await enqueueBookingReminders(
      tx,
      {
        appointmentId: created.id,
        startsAt: created.startsAt,
        toEmail: await clientEmail(tx, created.clientId),
      },
      settings.timezone,
      now,
    );
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "appointment.created",
      entity: "appointments",
      entityId: created.id,
      metadata: { byStaff: isStaff(actor), roomId: created.roomId },
    });
    return created;
  }, TRANSACTION_OPTIONS);

  return toAppointmentDto(appointment, audience);
}
