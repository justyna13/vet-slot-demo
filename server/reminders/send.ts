/**
 * Reminder sender (plan 7.7), called by the cron endpoint
 * `POST /api/v1/internal/cron/reminders` (stage 4).
 *
 * Each due reminder is processed in its own short transaction that holds a
 * row lock (`FOR UPDATE SKIP LOCKED`) while the e-mail is sent, so two
 * overlapping cron runs never pick the same row, and a sent row is
 * committed as `sent` and never picked again. Delivery is at-least-once:
 * if the process dies after the SMTP call but before the commit, that one
 * reminder is sent again on the next run.
 */
import {
  AppointmentStatus,
  ReminderKind,
  ReminderStatus,
} from "../../generated/prisma/enums";
import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import { sendEmail, type EmailMessage } from "../email/sender";
import { logger } from "../logger";
import { renderReminder } from "./templates";

export const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5 * 60_000;

export type SendRemindersOptions = {
  now?: Date;
  /** Maximum number of reminders handled in one run. */
  batchSize?: number;
  /**
   * Upper bound for one SMTP call; must stay well below the transaction
   * timeout, otherwise a hung server would keep the row first in the queue.
   */
  sendTimeoutMs?: number;
  send?: (message: EmailMessage) => Promise<void>;
};

export type SendRemindersResult = {
  sent: number;
  /** Failed now, will be retried on a later run. */
  retried: number;
  /** Failed for the last allowed time. */
  failed: number;
  /** No longer relevant (visit cancelled, moved into the past, address removed). */
  skipped: number;
};

type Outcome = keyof SendRemindersResult;

const APPOINTMENT_KINDS_FOR_ACTIVE_VISIT = new Set<ReminderKind>([
  ReminderKind.booking_confirmation,
  ReminderKind.appointment_day_before,
  ReminderKind.reschedule,
]);

const activationSelect = {
  createdByStaffId: true,
  user: { select: { emailVerified: true } },
} as const;

/**
 * A staff-created client whose e-mail is not verified has no password or
 * Google sign-in yet (activation verifies the address, plan 7.9).
 */
function isActivationPending(
  client:
    | { createdByStaffId: string | null; user: { emailVerified: boolean } }
    | undefined,
) {
  return Boolean(client?.createdByStaffId && !client.user.emailVerified);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`E-mail send timed out after ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function sendDueReminders(
  options: SendRemindersOptions = {},
): Promise<SendRemindersResult> {
  const now = options.now ?? new Date();
  const batchSize = options.batchSize ?? 50;
  const send = options.send ?? sendEmail;
  const sendTimeoutMs = options.sendTimeoutMs ?? 20_000;
  const settings = await loadClinicSettings(prisma);
  const result: SendRemindersResult = {
    sent: 0,
    retried: 0,
    failed: 0,
    skipped: 0,
  };

  for (let i = 0; i < batchSize; i += 1) {
    const outcome = await prisma.$transaction(
      async (tx): Promise<Outcome | null> => {
        const [due] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM reminders
          WHERE status = 'pending' AND send_at <= ${now}
          ORDER BY send_at, id
          LIMIT 1
          FOR UPDATE SKIP LOCKED`;
        if (!due) return null;

        const reminder = await tx.reminder.findUniqueOrThrow({
          where: { id: due.id },
          include: {
            appointment: {
              select: {
                status: true,
                startsAt: true,
                client: { select: activationSelect },
              },
            },
            vaccination: {
              select: {
                nextDueOn: true,
                pet: { select: { client: { select: activationSelect } } },
              },
            },
          },
        });

        const appointment = reminder.appointment;
        const stale =
          !reminder.toEmail ||
          (reminder.kind === ReminderKind.vaccination_due
            ? !reminder.vaccination?.nextDueOn
            : !appointment ||
              (reminder.kind === ReminderKind.cancellation
                ? appointment.status !== AppointmentStatus.cancelled
                : APPOINTMENT_KINDS_FOR_ACTIVE_VISIT.has(reminder.kind) &&
                  (appointment.status !== AppointmentStatus.confirmed ||
                    appointment.startsAt <= now)));
        if (stale) {
          await tx.reminder.update({
            where: { id: reminder.id },
            data: { status: ReminderStatus.skipped },
          });
          return "skipped";
        }

        const message = renderReminder({
          kind: reminder.kind,
          to: reminder.toEmail,
          clinicName: settings.name,
          timezone: settings.timezone,
          at:
            reminder.kind === ReminderKind.vaccination_due
              ? reminder.vaccination!.nextDueOn!
              : appointment!.startsAt,
          activationPending: isActivationPending(
            appointment?.client ?? reminder.vaccination?.pet.client,
          ),
        });
        const attempts = reminder.attempts + 1;

        try {
          await withTimeout(send(message), sendTimeoutMs);
        } catch (error) {
          const final = attempts >= MAX_ATTEMPTS;
          await tx.reminder.update({
            where: { id: reminder.id },
            data: {
              attempts,
              status: final ? ReminderStatus.failed : ReminderStatus.pending,
              lastError: String(
                error instanceof Error ? error.message : error,
              ).slice(0, 500),
              ...(final
                ? {}
                : {
                    sendAt: new Date(now.getTime() + attempts * RETRY_DELAY_MS),
                  }),
            },
          });
          logger.warn(
            { reminderId: reminder.id, kind: reminder.kind, attempts },
            "Reminder e-mail failed",
          );
          return final ? "failed" : "retried";
        }

        await tx.reminder.update({
          where: { id: reminder.id },
          data: {
            attempts,
            status: ReminderStatus.sent,
            sentAt: now,
            lastError: null,
          },
        });
        return "sent";
      },
      { maxWait: 15_000, timeout: 60_000 },
    );

    if (outcome === null) break;
    result[outcome] += 1;
  }

  if (result.sent + result.retried + result.failed + result.skipped > 0) {
    logger.info(result, "Reminders processed");
  }
  return result;
}

/**
 * After a booking, move or cancellation: send what is due now (the
 * confirmation e-mail) without waiting for the next cron run.
 */
export const sendRemindersNow = {
  name: "send-reminders",
  run: () => sendDueReminders({ batchSize: 10 }),
};
