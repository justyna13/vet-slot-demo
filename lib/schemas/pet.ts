/**
 * Pet input schemas shared by the API (`server/pets`) and the forms, so the
 * browser checks exactly what the server checks. Browser-safe imports only.
 */
import { z } from "zod";

import { PetSex, PetSpecies } from "../../generated/prisma/enums";
import { parseLocalDate } from "../../server/time/clinic-time";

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
