/**
 * Reading, editing and soft-deleting pets. Clients reach only their own
 * pets (others are reported as missing); staff reach every pet of an
 * active client and their reads are audited (`pet.read`).
 */
import { z } from "zod";

import {
  AppointmentStatus,
  PetSex,
  PetSpecies,
} from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import { isStaff, type Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { birthDateSchema, toPetDto, type PetDto } from "./create";

export const updatePetSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    species: z.enum(PetSpecies),
    breed: z.string().trim().max(100).nullable(),
    sex: z.enum(PetSex),
    birthDate: birthDateSchema.nullable(),
    notes: z.string().trim().max(1000).nullable(),
  })
  .partial()
  .strict();
export type UpdatePetInput = z.input<typeof updatePetSchema>;

const notFound = () => new ApiError(404, "NOT_FOUND", "Pet not found.");

/** The pet if the actor may see it (not deleted, owner not anonymised). */
async function accessiblePet(id: string, actor: Actor) {
  const pet = await prisma.pet.findFirst({
    where: {
      id,
      deletedAt: null,
      client: { anonymizedAt: null },
      ...(isStaff(actor) ? {} : { clientId: actor.clientId ?? "" }),
    },
  });
  if (!pet) throw notFound();
  return pet;
}

export async function listOwnPets(actor: Actor): Promise<PetDto[]> {
  const pets = await prisma.pet.findMany({
    where: { clientId: actor.clientId ?? "", deletedAt: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return pets.map(toPetDto);
}

export async function getPet(id: string, actor: Actor): Promise<PetDto> {
  const pet = await accessiblePet(id, actor);
  if (isStaff(actor)) {
    await writeAudit(prisma, {
      actorId: actor.userId,
      action: "pet.read",
      entity: "pets",
      entityId: pet.id,
    });
  }
  return toPetDto(pet);
}

export async function updatePet(
  id: string,
  rawInput: UpdatePetInput,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<PetDto> {
  const input = updatePetSchema.parse(rawInput);
  const now = options.now ?? new Date();
  if (input.birthDate && input.birthDate > now.toISOString().slice(0, 10)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Birth date is in the future.",
      {
        issues: [{ path: "birthDate", code: "too_big" }],
      },
    );
  }
  await accessiblePet(id, actor);

  const updated = await prisma.$transaction(async (tx) => {
    const pet = await tx.pet.update({
      where: { id },
      data: {
        ...input,
        birthDate:
          input.birthDate === undefined
            ? undefined
            : input.birthDate === null
              ? null
              : new Date(`${input.birthDate}T00:00:00Z`),
      },
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "pet.updated",
      entity: "pets",
      entityId: id,
      metadata: { fields: Object.keys(input), byStaff: isStaff(actor) },
    });
    return pet;
  });
  return toPetDto(updated);
}

/**
 * Soft delete. A pet with future confirmed visits cannot be removed until
 * they are cancelled (`409 CONFLICTS_PRESENT` lists them).
 */
export async function deletePet(
  id: string,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<void> {
  const now = options.now ?? new Date();
  await accessiblePet(id, actor);
  await prisma.$transaction(async (tx) => {
    const upcoming = await tx.appointment.findMany({
      where: {
        petId: id,
        status: AppointmentStatus.confirmed,
        startsAt: { gt: now },
      },
      select: { id: true, startsAt: true },
      orderBy: { startsAt: "asc" },
    });
    if (upcoming.length > 0) {
      throw new ApiError(
        409,
        "CONFLICTS_PRESENT",
        "Cancel the pet's upcoming visits first.",
        {
          appointments: upcoming.map((a) => ({
            id: a.id,
            startsAt: a.startsAt.toISOString(),
          })),
        },
      );
    }
    await tx.pet.update({ where: { id }, data: { deletedAt: now } });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "pet.deleted",
      entity: "pets",
      entityId: id,
      metadata: { byStaff: isStaff(actor) },
    });
  });
}

/** Visits (newest first) and vaccinations of a pet. Staff also get notes. */
export async function getPetHistory(id: string, actor: Actor) {
  const pet = await accessiblePet(id, actor);
  const [appointments, vaccinations] = await Promise.all([
    prisma.appointment.findMany({
      where: { petId: id },
      orderBy: { startsAt: "desc" },
      include: {
        visitType: { select: { code: true } },
        doctor: { select: { displayName: true } },
      },
    }),
    prisma.vaccination.findMany({
      where: { petId: id },
      orderBy: { administeredOn: "desc" },
    }),
  ]);
  if (isStaff(actor)) {
    await writeAudit(prisma, {
      actorId: actor.userId,
      action: "pet.read",
      entity: "pets",
      entityId: id,
      metadata: { view: "history" },
    });
  }
  return {
    pet: toPetDto(pet),
    appointments: appointments.map((a) => ({
      id: a.id,
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      status: a.status,
      visitTypeCode: a.visitType.code,
      doctorName: a.doctor.displayName,
      isUrgent: a.isUrgent,
      staffNote: a.staffNote,
    })),
    vaccinations: vaccinations.map((v) => ({
      id: v.id,
      vaccineName: v.vaccineName,
      administeredOn: v.administeredOn.toISOString().slice(0, 10),
      nextDueOn: v.nextDueOn?.toISOString().slice(0, 10) ?? null,
      appointmentId: v.appointmentId,
    })),
  };
}
