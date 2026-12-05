/** Read side of appointments for clients (`/appointments/mine`, `/appointments/{id}`). */
import { z } from "zod";

import type { Prisma } from "../../generated/prisma/client";
import { AppointmentStatus } from "../../generated/prisma/enums";
import { isStaff, type Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { notFound } from "./rules";
import { toAppointmentDto, type AppointmentDto } from "./store";

export const pageSchema = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const listMineQuerySchema = z.object({
  status: z.enum(AppointmentStatus).optional(),
  /** ISO instant; visits starting at or after it. */
  from: z.iso.datetime({ offset: true }).optional(),
  /** ISO instant; visits starting before it. */
  to: z.iso.datetime({ offset: true }).optional(),
  ...pageSchema,
});
export type ListMineQuery = z.output<typeof listMineQuerySchema>;

const include = {
  pet: { select: { name: true } },
  visitType: { select: { code: true } },
  doctor: { select: { displayName: true } },
} satisfies Prisma.AppointmentInclude;

type Enriched = Prisma.AppointmentGetPayload<{ include: typeof include }>;

export type AppointmentDetailsDto = AppointmentDto & {
  petName: string;
  visitTypeCode: string;
  doctorName: string;
};

function details(
  appointment: Enriched,
  audience: "client" | "staff",
): AppointmentDetailsDto {
  return {
    ...toAppointmentDto(appointment, audience),
    petName: appointment.pet.name,
    visitTypeCode: appointment.visitType.code,
    doctorName: appointment.doctor.displayName,
  };
}

export async function listClientAppointments(
  actor: Actor,
  query: ListMineQuery,
): Promise<{ items: AppointmentDetailsDto[]; total: number }> {
  const where: Prisma.AppointmentWhereInput = {
    clientId: actor.clientId ?? "",
    ...(query.status ? { status: query.status } : {}),
    ...(query.from || query.to
      ? {
          startsAt: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lt: new Date(query.to) } : {}),
          },
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.appointment.findMany({
      where,
      include,
      orderBy: { startsAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.appointment.count({ where }),
  ]);
  return { items: items.map((a) => details(a, "client")), total };
}

export async function getAppointment(
  id: string,
  actor: Actor,
): Promise<AppointmentDetailsDto> {
  const appointment = await prisma.appointment.findFirst({
    where: {
      id,
      ...(isStaff(actor) ? {} : { clientId: actor.clientId ?? "" }),
    },
    include,
  });
  if (!appointment) throw notFound();
  return details(appointment, isStaff(actor) ? "staff" : "client");
}
