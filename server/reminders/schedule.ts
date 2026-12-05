/**
 * Reminder outbox rows for appointments (plan 7.7). Written inside the
 * caller's transaction. `reminders` has one row per (kind, appointment), so
 * a reschedule re-arms the existing row instead of inserting a duplicate.
 */
import type { Prisma } from "../../generated/prisma/client";
import { ReminderKind, ReminderStatus } from "../../generated/prisma/enums";
import { addLocalDays, localDateOf, localTimeToUtc } from "../time/clinic-time";

type Db = Pick<Prisma.TransactionClient, "reminder">;

const DAY_BEFORE_AT_MIN = 18 * 60;
const VACCINATION_AT_MIN = 9 * 60;

/** 18:00 clinic time on the local day before the visit. */
export function dayBeforeSendAt(startsAt: number, zone: string): number {
  const visitDate = localDateOf(startsAt, zone);
  return localTimeToUtc(addLocalDays(visitDate, -1), DAY_BEFORE_AT_MIN, zone);
}

/** 09:00 clinic time seven days before the due date (`YYYY-MM-DD`). */
export function vaccinationSendAt(nextDueOn: string, zone: string): number {
  return localTimeToUtc(addLocalDays(nextDueOn, -7), VACCINATION_AT_MIN, zone);
}

type AppointmentTarget = {
  appointmentId: string;
  startsAt: Date;
  toEmail: string;
};

async function arm(
  db: Db,
  kind: ReminderKind,
  target: AppointmentTarget,
  sendAt: Date,
) {
  const pending = {
    toEmail: target.toEmail,
    sendAt,
    sentAt: null,
    status: ReminderStatus.pending,
    attempts: 0,
    lastError: null,
  };
  await db.reminder.upsert({
    where: {
      kind_appointmentId: { kind, appointmentId: target.appointmentId },
    },
    create: { kind, appointmentId: target.appointmentId, ...pending },
    update: pending,
  });
}

async function armDayBefore(
  db: Db,
  target: AppointmentTarget,
  zone: string,
  now: Date,
) {
  const sendAt = dayBeforeSendAt(target.startsAt.getTime(), zone);
  if (sendAt > now.getTime()) {
    await arm(
      db,
      ReminderKind.appointment_day_before,
      target,
      new Date(sendAt),
    );
  }
}

/** Marks every pending reminder of the appointment as skipped. */
export async function skipPendingReminders(db: Db, appointmentId: string) {
  await db.reminder.updateMany({
    where: { appointmentId, status: ReminderStatus.pending },
    data: { status: ReminderStatus.skipped },
  });
}

/** On booking: confirmation now, and the day-before reminder if still ahead. */
export async function enqueueBookingReminders(
  db: Db,
  target: AppointmentTarget,
  zone: string,
  now: Date,
) {
  await arm(db, ReminderKind.booking_confirmation, target, now);
  await armDayBefore(db, target, zone, now);
}

/** On reschedule: pending reminders are skipped, then re-armed for the new time. */
export async function enqueueRescheduleReminders(
  db: Db,
  target: AppointmentTarget,
  zone: string,
  now: Date,
) {
  await skipPendingReminders(db, target.appointmentId);
  await arm(db, ReminderKind.reschedule, target, now);
  await armDayBefore(db, target, zone, now);
}

/** On cancellation: pending reminders are skipped and a cancellation e-mail queued. */
export async function enqueueCancellationReminders(
  db: Db,
  target: AppointmentTarget,
  now: Date,
) {
  await skipPendingReminders(db, target.appointmentId);
  await arm(db, ReminderKind.cancellation, target, now);
}

/**
 * Vaccination record with `next_due_on`: one `vaccination_due` reminder at
 * 09:00 clinic time seven days before the due date (skipped when that is
 * already past). Re-arms the existing row when the due date changes.
 */
export async function enqueueVaccinationReminder(
  db: Db,
  target: { vaccinationId: string; nextDueOn: string | null; toEmail: string },
  zone: string,
  now: Date,
) {
  const where = {
    kind_vaccinationId: {
      kind: ReminderKind.vaccination_due,
      vaccinationId: target.vaccinationId,
    },
  };
  const sendAt = target.nextDueOn
    ? vaccinationSendAt(target.nextDueOn, zone)
    : null;
  if (sendAt === null || sendAt <= now.getTime()) {
    await db.reminder.updateMany({
      where: {
        kind: ReminderKind.vaccination_due,
        vaccinationId: target.vaccinationId,
        status: ReminderStatus.pending,
      },
      data: { status: ReminderStatus.skipped },
    });
    return;
  }
  const pending = {
    toEmail: target.toEmail,
    sendAt: new Date(sendAt),
    sentAt: null,
    status: ReminderStatus.pending,
    attempts: 0,
    lastError: null,
  };
  await db.reminder.upsert({
    where,
    create: {
      kind: ReminderKind.vaccination_due,
      vaccinationId: target.vaccinationId,
      ...pending,
    },
    update: pending,
  });
}
