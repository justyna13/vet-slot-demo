/** Profile input schema shared by `PATCH /me` and the profile form. */
import { z } from "zod";

const name = z.string().trim().min(1).max(100);

/** Digits, spaces, brackets and dashes, optionally with a leading `+`. */
export const PHONE_PATTERN = /^\+?[0-9 ()-]{6,20}$/;

export const updateProfileSchema = z
  .object({
    firstName: name,
    lastName: name,
    phone: z.string().trim().regex(PHONE_PATTERN),
    marketingConsent: z.boolean(),
  })
  .partial()
  .strict();
