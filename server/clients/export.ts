/**
 * Data export for the signed-in client (`GET /me/data-export`, plan 7.8).
 * The client id always comes from the session, never from the request.
 * Staff notes are left out, as everywhere a client reads visits.
 */
import { writeAudit } from "../audit";
import type { Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { toPetDto } from "../pets/create";

const isoDate = (value: Date | null) =>
  value ? value.toISOString().slice(0, 10) : null;

export async function exportOwnData(
  actor: Actor,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  now = new Date(),
) {
  if (actor.role !== "client" || !actor.clientId) {
    throw new ApiError(403, "FORBIDDEN");
  }
  const clientId = actor.clientId;

  return prisma.$transaction(async (tx) => {
    const profile = await tx.clientProfile.findUniqueOrThrow({
      where: { id: clientId },
      include: {
        user: {
          select: { email: true, emailVerified: true, createdAt: true },
        },
        pets: {
          orderBy: { createdAt: "asc" },
          include: {
            vaccinations: { orderBy: { administeredOn: "asc" } },
          },
        },
        appointments: {
          orderBy: { startsAt: "asc" },
          include: {
            pet: { select: { name: true } },
            visitType: { select: { code: true } },
            doctor: { select: { displayName: true } },
          },
        },
      },
    });

    await writeAudit(tx, {
      actorId: actor.userId,
      action: "client.data_exported",
      entity: "client_profiles",
      entityId: clientId,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });

    return {
      exportedAt: now.toISOString(),
      profile: {
        id: profile.id,
        email: profile.user.email,
        emailVerified: profile.user.emailVerified,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: profile.phone,
        marketingConsent: profile.marketingConsent,
        privacyAcceptedAt: profile.privacyAcceptedAt?.toISOString() ?? null,
        accountCreatedAt: profile.user.createdAt.toISOString(),
      },
      pets: profile.pets.map((pet) => ({
        ...toPetDto(pet),
        deletedAt: pet.deletedAt?.toISOString() ?? null,
        vaccinations: pet.vaccinations.map((v) => ({
          id: v.id,
          vaccineName: v.vaccineName,
          administeredOn: isoDate(v.administeredOn)!,
          nextDueOn: isoDate(v.nextDueOn),
          appointmentId: v.appointmentId,
        })),
      })),
      appointments: profile.appointments.map((a) => ({
        id: a.id,
        petId: a.petId,
        petName: a.pet.name,
        visitTypeCode: a.visitType.code,
        doctorName: a.doctor.displayName,
        startsAt: a.startsAt.toISOString(),
        endsAt: a.endsAt.toISOString(),
        status: a.status,
        isUrgent: a.isUrgent,
        reason: a.reason,
        cancelledAt: a.cancelledAt?.toISOString() ?? null,
        cancellationReason: a.cancellationReason,
      })),
    };
  });
}
