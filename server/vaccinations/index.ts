/** Vaccination records (`POST /staff/vaccinations`) with their reminder (plan 7.7). */
import { z } from "zod";

import { writeAudit } from "../audit";
import { isStaff, type Actor } from "../auth/actor";
import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { enqueueVaccinationReminder } from "../reminders/schedule";
import { parseLocalDate } from "../time/clinic-time";

const calendarDate = z.string().refine((value) => {
  try {
    parseLocalDate(value);
    return true;
  } catch {
    return false;
  }
}, "Expected a valid YYYY-MM-DD date");

export const recordVaccinationSchema = z
  .object({
    petId: z.string().min(1),
    vaccineName: z.string().trim().min(1).max(100),
    administeredOn: calendarDate,
    nextDueOn: calendarDate.nullish(),
    appointmentId: z.string().min(1).nullish(),
  })
  .refine((v) => !v.nextDueOn || v.nextDueOn > v.administeredOn, {
    path: ["nextDueOn"],
    message: "Must be after the administration date",
  });
export type RecordVaccinationInput = z.input<typeof recordVaccinationSchema>;

const toDate = (value: string) => new Date(`${value}T00:00:00Z`);

export async function recordVaccination(
  rawInput: RecordVaccinationInput,
  actor: Actor,
  options: { now?: Date } = {},
) {
  if (!isStaff(actor)) throw new ApiError(403, "FORBIDDEN");
  const input = recordVaccinationSchema.parse(rawInput);
  const now = options.now ?? new Date();

  const vaccination = await prisma.$transaction(async (tx) => {
    const pet = await tx.pet.findFirst({
      where: {
        id: input.petId,
        deletedAt: null,
        client: { anonymizedAt: null },
      },
      select: {
        id: true,
        client: { select: { user: { select: { email: true } } } },
      },
    });
    if (!pet) throw new ApiError(404, "NOT_FOUND", "Pet not found.");
    if (input.appointmentId) {
      const appointment = await tx.appointment.findFirst({
        where: { id: input.appointmentId, petId: pet.id },
        select: { id: true },
      });
      if (!appointment) {
        throw new ApiError(
          404,
          "NOT_FOUND",
          "Appointment not found for this pet.",
        );
      }
    }

    const created = await tx.vaccination.create({
      data: {
        petId: pet.id,
        vaccineName: input.vaccineName,
        administeredOn: toDate(input.administeredOn),
        nextDueOn: input.nextDueOn ? toDate(input.nextDueOn) : null,
        appointmentId: input.appointmentId ?? null,
        createdById: actor.userId,
      },
    });
    const settings = await loadClinicSettings(tx);
    await enqueueVaccinationReminder(
      tx,
      {
        vaccinationId: created.id,
        nextDueOn: input.nextDueOn ?? null,
        toEmail: pet.client.user.email,
      },
      settings.timezone,
      now,
    );
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "vaccination.recorded",
      entity: "vaccinations",
      entityId: created.id,
      metadata: { petId: pet.id },
    });
    return created;
  });

  return {
    id: vaccination.id,
    petId: vaccination.petId,
    vaccineName: vaccination.vaccineName,
    administeredOn: input.administeredOn,
    nextDueOn: input.nextDueOn ?? null,
    appointmentId: vaccination.appointmentId,
  };
}
