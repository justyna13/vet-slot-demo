/** Reception's client search and client card (`/staff/clients`). */
import { z } from "zod";

import type { Prisma } from "../../generated/prisma/client";
import { writeAudit } from "../audit";
import type { Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { toPetDto } from "../pets/create";

export const searchClientsQuerySchema = z.object({
  /** Matches first or last name, e-mail or phone (case-insensitive). */
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type SearchClientsQuery = z.output<typeof searchClientsQuerySchema>;

export async function searchClients(query: SearchClientsQuery) {
  const words = (query.search ?? "").split(/\s+/).filter(Boolean);
  const where: Prisma.ClientProfileWhereInput = {
    anonymizedAt: null,
    AND: words.map((word) => ({
      OR: [
        { firstName: { contains: word, mode: "insensitive" } },
        { lastName: { contains: word, mode: "insensitive" } },
        { phone: { contains: word } },
        { user: { email: { contains: word, mode: "insensitive" } } },
      ],
    })),
  };
  const [rows, total] = await Promise.all([
    prisma.clientProfile.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        user: {
          select: {
            email: true,
            emailVerified: true,
            _count: { select: { accounts: true } },
          },
        },
        _count: { select: { pets: { where: { deletedAt: null } } } },
      },
    }),
    prisma.clientProfile.count({ where }),
  ]);
  return {
    items: rows.map((c) => ({
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName,
      email: c.user.email,
      phone: c.phone,
      emailVerified: c.user.emailVerified,
      /** False for staff-created accounts not yet activated (no password, no Google). */
      activated: c.user._count.accounts > 0,
      petCount: c._count.pets,
    })),
    total,
  };
}

/** Profile, pets and visits of one client; every read is audited. */
export async function getClientCard(id: string, actor: Actor) {
  const client = await prisma.clientProfile.findFirst({
    where: { id, anonymizedAt: null },
    include: {
      user: {
        select: {
          email: true,
          emailVerified: true,
          _count: { select: { accounts: true } },
        },
      },
      pets: { where: { deletedAt: null }, orderBy: { name: "asc" } },
      appointments: {
        orderBy: { startsAt: "desc" },
        take: 50,
        include: {
          pet: { select: { name: true } },
          visitType: { select: { code: true } },
          doctor: { select: { displayName: true } },
        },
      },
    },
  });
  if (!client) throw new ApiError(404, "NOT_FOUND", "Client not found.");

  await writeAudit(prisma, {
    actorId: actor.userId,
    action: "client.read",
    entity: "client_profiles",
    entityId: id,
  });

  return {
    id: client.id,
    firstName: client.firstName,
    lastName: client.lastName,
    email: client.user.email,
    phone: client.phone,
    emailVerified: client.user.emailVerified,
    activated: client.user._count.accounts > 0,
    marketingConsent: client.marketingConsent,
    privacyAcceptedAt: client.privacyAcceptedAt?.toISOString() ?? null,
    createdByStaffId: client.createdByStaffId,
    pets: client.pets.map(toPetDto),
    appointments: client.appointments.map((a) => ({
      id: a.id,
      petId: a.petId,
      petName: a.pet.name,
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      status: a.status,
      visitTypeCode: a.visitType.code,
      doctorName: a.doctor.displayName,
      isUrgent: a.isUrgent,
      version: a.version,
      staffNote: a.staffNote,
    })),
  };
}
