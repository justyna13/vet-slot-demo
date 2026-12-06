/**
 * Reception calendar (`GET /staff/calendar`): visits in a range grouped by
 * doctor or room, with doctor time off or room blocks for the same range.
 */
import { z } from "zod";

import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";

const MAX_RANGE_MS = 31 * 24 * 3_600_000;

export const calendarQuerySchema = z.object({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  groupBy: z.enum(["doctor", "room"]).default("doctor"),
});
export type CalendarQuery = z.output<typeof calendarQuerySchema>;

export async function getCalendar(query: CalendarQuery) {
  const from = new Date(query.from);
  const to = new Date(query.to);
  if (to <= from || to.getTime() - from.getTime() > MAX_RANGE_MS) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "The range must be positive and at most 31 days.",
    );
  }
  const overlaps = { startsAt: { lt: to }, endsAt: { gt: from } };

  const appointments = await prisma.appointment.findMany({
    where: { startsAt: { lt: to }, occupiedUntil: { gt: from } },
    orderBy: { startsAt: "asc" },
    include: {
      pet: { select: { name: true, species: true } },
      client: { select: { firstName: true, lastName: true } },
      visitType: { select: { code: true } },
      doctor: { select: { displayName: true } },
      room: { select: { name: true } },
    },
  });

  const items = appointments.map((a) => ({
    id: a.id,
    startsAt: a.startsAt.toISOString(),
    endsAt: a.endsAt.toISOString(),
    occupiedUntil: a.occupiedUntil.toISOString(),
    status: a.status,
    isUrgent: a.isUrgent,
    version: a.version,
    doctorId: a.doctorId,
    doctorName: a.doctor.displayName,
    roomId: a.roomId,
    roomName: a.room.name,
    visitTypeId: a.visitTypeId,
    visitTypeCode: a.visitType.code,
    petId: a.petId,
    petName: a.pet.name,
    petSpecies: a.pet.species,
    clientId: a.clientId,
    clientName: [a.client.firstName, a.client.lastName]
      .filter(Boolean)
      .join(" "),
    reason: a.reason,
    staffNote: a.staffNote,
  }));

  if (query.groupBy === "doctor") {
    const doctors = await prisma.doctor.findMany({
      where: { active: true },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      include: { timeOff: { where: overlaps, orderBy: { startsAt: "asc" } } },
    });
    return {
      groupBy: query.groupBy,
      groups: doctors.map((d) => ({
        id: d.id,
        name: d.displayName,
        unavailable: d.timeOff.map((t) => ({
          startsAt: t.startsAt.toISOString(),
          endsAt: t.endsAt.toISOString(),
          reason: t.reason,
        })),
        appointments: items.filter((i) => i.doctorId === d.id),
      })),
    };
  }

  const rooms = await prisma.room.findMany({
    where: { active: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    include: { blocks: { where: overlaps, orderBy: { startsAt: "asc" } } },
  });
  return {
    groupBy: query.groupBy,
    groups: rooms.map((r) => ({
      id: r.id,
      name: r.name,
      unavailable: r.blocks.map((b) => ({
        startsAt: b.startsAt.toISOString(),
        endsAt: b.endsAt.toISOString(),
        reason: b.reason,
      })),
      appointments: items.filter((i) => i.roomId === r.id),
    })),
  };
}
