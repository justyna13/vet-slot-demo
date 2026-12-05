/**
 * Creating a pet for a client (plan 7.9 step 3, `POST /staff/clients/:id/pets`
 * and the client's own `POST /pets`). Clients may only add pets to their own
 * profile; staff to any active (not anonymised) client.
 */
import { z } from "zod";

import { PetSex, PetSpecies } from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import { isStaff, type Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { parseLocalDate } from "../time/clinic-time";

/** Empty text becomes null; idempotent, so a parsed input parses again. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const birthDateSchema = z.string().refine((value) => {
  try {
    parseLocalDate(value);
    return true;
  } catch {
    return false;
  }
}, "Invalid date");

export const createPetSchema = z.object({
  name: z.string().trim().min(1).max(100),
  species: z.enum(PetSpecies),
  breed: optionalText(100),
  sex: z.enum(PetSex).default(PetSex.unknown),
  /** Calendar date `YYYY-MM-DD`; not in the future. */
  birthDate: birthDateSchema.optional(),
  notes: optionalText(1000),
});
export type CreatePetInput = z.input<typeof createPetSchema>;

export type PetDto = {
  id: string;
  clientId: string;
  name: string;
  species: PetSpecies;
  breed: string | null;
  sex: PetSex;
  birthDate: string | null;
  notes: string | null;
};

export async function createPet(
  clientId: string,
  rawInput: CreatePetInput,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<PetDto> {
  const input = createPetSchema.parse(rawInput);
  const now = options.now ?? new Date();
  if (!isStaff(actor) && actor.clientId !== clientId) {
    throw new ApiError(404, "NOT_FOUND", "Client not found.");
  }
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

  const pet = await prisma.$transaction(async (tx) => {
    const client = await tx.clientProfile.findFirst({
      where: { id: clientId, anonymizedAt: null },
      select: { id: true },
    });
    if (!client) throw new ApiError(404, "NOT_FOUND", "Client not found.");

    const created = await tx.pet.create({
      data: {
        clientId,
        name: input.name,
        species: input.species,
        breed: input.breed,
        sex: input.sex,
        birthDate: input.birthDate
          ? new Date(`${input.birthDate}T00:00:00Z`)
          : null,
        notes: input.notes,
      },
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "pet.created",
      entity: "pets",
      entityId: created.id,
      metadata: { clientId, byStaff: isStaff(actor) },
    });
    return created;
  });

  return toPetDto(pet);
}

export function toPetDto(pet: {
  id: string;
  clientId: string;
  name: string;
  species: PetSpecies;
  breed: string | null;
  sex: PetSex;
  birthDate: Date | null;
  notes: string | null;
}): PetDto {
  return {
    id: pet.id,
    clientId: pet.clientId,
    name: pet.name,
    species: pet.species,
    breed: pet.breed,
    sex: pet.sex,
    birthDate: pet.birthDate?.toISOString().slice(0, 10) ?? null,
    notes: pet.notes,
  };
}
