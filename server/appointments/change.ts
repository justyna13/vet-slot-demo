/**
 * Cancel, reschedule and status changes (plan 7.4, 7.5). Every change is
 * one transaction with an `appointment_events` row, reminder updates and an
 * audit entry, guarded by optimistic locking on `version`.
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
import { transactionWithRetry } from "../db/transaction";
import { ApiError } from "../http/errors";
import {
  enqueueCancellationReminders,
  enqueueRescheduleReminders,
  skipPendingReminders,
} from "../reminders/schedule";
import { localDateOf } from "../time/clinic-time";
import type { ServiceOptions } from "./book";
import {
  assertClientMayChange,
  assertTransition,
  conflict,
  isStaff,
  notFound,
  slotCheckError,
  type Actor,
} from "./rules";
import {
  cancelAppointmentSchema,
  changeStatusSchema,
  rescheduleAppointmentSchema,
  updateStaffNoteSchema,
  type CancelAppointmentInput,
  type UpdateStaffNoteInput,
  type ChangeStatusInput,
  type RescheduleAppointmentInput,
} from "./schemas";
import {
  TRANSACTION_OPTIONS,
  clientEmail,
  snapshot,
  toAppointmentDto,
  updateWithVersion,
  writeEvent,
  writeWithRoomFallback,
  type AppointmentDto,
  type Tx,
} from "./store";

const audienceOf = (actor: Actor) => (isStaff(actor) ? "staff" : "client");

/** Clients see only their own appointments; others are reported as missing. */
async function loadForChange(tx: Tx, id: string, actor: Actor) {
  const appointment = await tx.appointment.findFirst({
    where: {
      id,
      ...(isStaff(actor) ? {} : { clientId: actor.clientId ?? "" }),
    },
  });
  if (!appointment) throw notFound();
  return appointment;
}

function assertVersion(expected: number | undefined, actual: number) {
  if (expected !== undefined && expected !== actual) {
    throw conflict(
      "VERSION_CONFLICT",
      "The appointment was changed by someone else.",
    );
  }
}

export async function cancelAppointment(
  id: string,
  rawInput: CancelAppointmentInput,
  actor: Actor,
  options: ServiceOptions = {},
): Promise<AppointmentDto> {
  const input = cancelAppointmentSchema.parse(rawInput);
  const now = options.now ?? new Date();
  if (isStaff(actor) && !input.reason) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "A reason is required when staff cancel a visit.",
      { issues: [{ path: "reason", code: "required" }] },
    );
  }

  const updated = await transactionWithRetry(async (tx) => {
    const settings = await loadClinicSettings(tx);
    const current = await loadForChange(tx, id, actor);
    assertTransition(current.status, "cancelled", {
      actor,
      startsAt: current.startsAt,
      now,
    });
    if (!isStaff(actor)) {
      assertClientMayChange(
        current.startsAt,
        now,
        settings.cancellationWindowH,
      );
    }
    assertVersion(input.version, current.version);

    const cancelled = await updateWithVersion(tx, id, current.version, {
      status: AppointmentStatus.cancelled,
      cancelledById: actor.userId,
      cancelledAt: now,
      cancellationReason: input.reason ?? null,
    });
    await writeEvent(tx, {
      appointmentId: id,
      actorId: actor.userId,
      type: AppointmentEventType.cancelled,
      before: snapshot(current),
      after: { ...snapshot(cancelled), reason: input.reason ?? null },
    });
    await enqueueCancellationReminders(
      tx,
      {
        appointmentId: id,
        startsAt: cancelled.startsAt,
        toEmail: await clientEmail(tx, cancelled.clientId),
      },
      now,
    );
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "appointment.cancelled",
      entity: "appointments",
      entityId: id,
      metadata: { byStaff: isStaff(actor) },
    });
    return cancelled;
  }, TRANSACTION_OPTIONS);

  return toAppointmentDto(updated, audienceOf(actor));
}

/**
 * Reschedule in place (decision D-1): times, doctor and room change on the
 * same row, so history stays linked. The current room is preferred.
 */
export async function rescheduleAppointment(
  id: string,
  rawInput: RescheduleAppointmentInput,
  actor: Actor,
  options: ServiceOptions = {},
): Promise<AppointmentDto> {
  const input = rescheduleAppointmentSchema.parse(rawInput);
  const now = options.now ?? new Date();
  if (input.roomId && !isStaff(actor)) throw new ApiError(403, "FORBIDDEN");

  const updated = await transactionWithRetry(async (tx) => {
    const settings = await loadClinicSettings(tx);
    const current = await loadForChange(tx, id, actor);
    if (current.status !== AppointmentStatus.confirmed) {
      throw conflict(
        "INVALID_TRANSITION",
        `Cannot reschedule a ${current.status} visit.`,
        { from: current.status, reason: "TERMINAL_STATUS" },
      );
    }
    if (!isStaff(actor)) {
      assertClientMayChange(
        current.startsAt,
        now,
        settings.cancellationWindowH,
      );
    }
    assertVersion(input.version, current.version);

    const doctorId = input.doctorId ?? current.doctorId;
    const context = await loadAvailabilityContext(tx, {
      visitTypeId: current.visitTypeId,
      date: localDateOf(input.startsAt.getTime(), settings.timezone),
      doctorId,
      petId: current.petId,
      excludeAppointmentId: id,
    });
    const check = checkSlot(context, input.startsAt.getTime(), doctorId, {
      audience: audienceOf(actor),
      now: now.getTime(),
    });
    if (!check.ok) throw slotCheckError(check);

    const { durationMin, bufferMin } = context.visitType;
    const endsAt = new Date(input.startsAt.getTime() + durationMin * 60_000);
    const occupiedUntil = new Date(endsAt.getTime() + bufferMin * 60_000);
    let roomIds = check.roomIds.includes(current.roomId)
      ? [current.roomId, ...check.roomIds.filter((r) => r !== current.roomId)]
      : check.roomIds;
    if (input.roomId) {
      if (!roomIds.includes(input.roomId)) {
        throw conflict("SLOT_TAKEN", "The requested room is not free.", {
          reason: "NO_ROOM",
        });
      }
      roomIds = [input.roomId];
    }

    const moved = await writeWithRoomFallback(tx, roomIds, (roomId) =>
      updateWithVersion(tx, id, current.version, {
        startsAt: input.startsAt,
        endsAt,
        occupiedUntil,
        doctorId,
        roomId,
      }),
    );
    await writeEvent(tx, {
      appointmentId: id,
      actorId: actor.userId,
      type: AppointmentEventType.rescheduled,
      before: snapshot(current),
      after: snapshot(moved),
    });
    await enqueueRescheduleReminders(
      tx,
      {
        appointmentId: id,
        startsAt: moved.startsAt,
        toEmail: await clientEmail(tx, moved.clientId),
      },
      settings.timezone,
      now,
    );
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "appointment.rescheduled",
      entity: "appointments",
      entityId: id,
      metadata: {
        byStaff: isStaff(actor),
        from: current.startsAt.toISOString(),
        to: moved.startsAt.toISOString(),
      },
    });
    return moved;
  }, TRANSACTION_OPTIONS);

  return toAppointmentDto(updated, audienceOf(actor));
}

/** Staff mark a visit `completed` (from its start) or `no_show` (after its start). */
export async function changeAppointmentStatus(
  id: string,
  rawInput: ChangeStatusInput,
  actor: Actor,
  options: ServiceOptions = {},
): Promise<AppointmentDto> {
  if (!isStaff(actor)) throw new ApiError(403, "FORBIDDEN");
  const input = changeStatusSchema.parse(rawInput);
  const now = options.now ?? new Date();

  const updated = await transactionWithRetry(async (tx) => {
    const current = await loadForChange(tx, id, actor);
    assertTransition(current.status, input.status, {
      actor,
      startsAt: current.startsAt,
      now,
    });
    assertVersion(input.version, current.version);

    const changed = await updateWithVersion(tx, id, current.version, {
      status: input.status,
    });
    await writeEvent(tx, {
      appointmentId: id,
      actorId: actor.userId,
      type: AppointmentEventType.status_changed,
      before: { status: current.status },
      after: { status: changed.status },
    });
    await skipPendingReminders(tx, id);
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "appointment.status_changed",
      entity: "appointments",
      entityId: id,
      metadata: { from: current.status, to: changed.status },
    });
    return changed;
  }, TRANSACTION_OPTIONS);

  return toAppointmentDto(updated, "staff");
}

/** Staff note on a visit; writes a `note_updated` event (plan 6.2). */
export async function updateStaffNote(
  id: string,
  rawInput: UpdateStaffNoteInput,
  actor: Actor,
): Promise<AppointmentDto> {
  if (!isStaff(actor)) throw new ApiError(403, "FORBIDDEN");
  const input = updateStaffNoteSchema.parse(rawInput);

  const updated = await transactionWithRetry(async (tx) => {
    const current = await loadForChange(tx, id, actor);
    assertVersion(input.version, current.version);
    const changed = await updateWithVersion(tx, id, current.version, {
      staffNote: input.staffNote || null,
    });
    await writeEvent(tx, {
      appointmentId: id,
      actorId: actor.userId,
      type: AppointmentEventType.note_updated,
      before: { staffNote: current.staffNote },
      after: { staffNote: changed.staffNote },
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "appointment.note_updated",
      entity: "appointments",
      entityId: id,
    });
    return changed;
  }, TRANSACTION_OPTIONS);

  return toAppointmentDto(updated, "staff");
}
