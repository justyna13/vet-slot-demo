/**
 * Account deletion by the client (`DELETE /me`, plan 7.8): personal data is
 * anonymised in place so foreign keys stay valid, all in one transaction.
 *
 * - Profile: placeholder names, no phone, no marketing consent,
 *   `anonymized_at` set.
 * - User: placeholder name, `deleted+<id>@invalid`, no avatar, banned, no
 *   sessions, linked accounts, two-factor or verification tokens, so
 *   nobody can sign in again.
 * - Reminders: every row of the client's visits and vaccinations loses its
 *   address (sent ones included); pending ones are skipped.
 * - Upcoming confirmed visits are cancelled (no one can come or be
 *   reminded, and they would block the slots). Past visits, pets and
 *   vaccinations stay linked to the anonymised profile as clinical history.
 * - The audit log keeps ids, IP and user agent (append-only security log);
 *   it never holds names, phone numbers or e-mail addresses of clients.
 */
import {
  AppointmentEventType,
  AppointmentStatus,
  ReminderStatus,
} from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import type { Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";

export const ANONYMIZED = {
  firstName: "Deleted",
  lastName: "Client",
  userName: "Deleted user",
  email: (userId: string) => `deleted+${userId}@invalid`,
} as const;

const CANCELLATION_REASON = "Account deleted";

export async function anonymizeOwnAccount(
  actor: Actor,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  now = new Date(),
) {
  if (actor.role !== "client" || !actor.clientId) {
    throw new ApiError(403, "FORBIDDEN");
  }
  const clientId = actor.clientId;
  const userId = actor.userId;

  await prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true },
      });

      const upcoming = await tx.appointment.findMany({
        where: {
          clientId,
          status: AppointmentStatus.confirmed,
          startsAt: { gt: now },
        },
        select: { id: true, status: true },
      });
      for (const appointment of upcoming) {
        await tx.appointment.update({
          where: { id: appointment.id },
          data: {
            status: AppointmentStatus.cancelled,
            cancelledById: userId,
            cancelledAt: now,
            cancellationReason: CANCELLATION_REASON,
            version: { increment: 1 },
          },
        });
        await tx.appointmentEvent.create({
          data: {
            appointmentId: appointment.id,
            actorId: userId,
            type: AppointmentEventType.cancelled,
            before: { status: appointment.status },
            after: {
              status: AppointmentStatus.cancelled,
              reason: CANCELLATION_REASON,
            },
          },
        });
      }

      const ownReminders = {
        OR: [
          { appointment: { clientId } },
          { vaccination: { pet: { clientId } } },
        ],
      };
      await tx.reminder.updateMany({
        where: { ...ownReminders, status: ReminderStatus.pending },
        data: { status: ReminderStatus.skipped },
      });
      await tx.reminder.updateMany({
        where: ownReminders,
        data: { toEmail: "" },
      });

      await tx.clientProfile.update({
        where: { id: clientId },
        data: {
          firstName: ANONYMIZED.firstName,
          lastName: ANONYMIZED.lastName,
          phone: null,
          marketingConsent: false,
          anonymizedAt: now,
        },
      });
      await tx.session.deleteMany({ where: { userId } });
      await tx.account.deleteMany({ where: { userId } });
      await tx.twoFactor.deleteMany({ where: { userId } });
      // Better Auth tokens reference the user by id or by e-mail address.
      await tx.verification.deleteMany({
        where: {
          OR: [
            { value: { contains: userId } },
            { value: { contains: user.email, mode: "insensitive" } },
            { identifier: { contains: user.email, mode: "insensitive" } },
          ],
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          name: ANONYMIZED.userName,
          email: ANONYMIZED.email(userId),
          emailVerified: false,
          image: null,
          twoFactorEnabled: false,
          banned: true,
          banReason: CANCELLATION_REASON,
          banExpires: null,
        },
      });

      await writeAudit(tx, {
        actorId: userId,
        action: "client.anonymized",
        entity: "client_profiles",
        entityId: clientId,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: { cancelledAppointments: upcoming.length },
      });
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
}
