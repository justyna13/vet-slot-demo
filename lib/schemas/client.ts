/**
 * Intake form schema shared by `POST /staff/clients` and the reception
 * form (plan 7.9). Browser-safe imports only.
 */
import { z } from "zod";

import { PHONE_PATTERN } from "./profile";

/** Same normalization as Better Auth (it lowercases e-mails on sign-up and lookup). */
export const normalizedEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

const name = z.string().trim().min(1).max(100);

export const createClientByStaffSchema = z.object({
  firstName: name,
  lastName: name,
  email: normalizedEmail,
  phone: z.string().trim().regex(PHONE_PATTERN),
  /** "The client gave consent to data processing (privacy policy)". */
  privacyConsent: z.literal(true),
  /** "The e-mail was read back to the client and confirmed". */
  emailReadBack: z.literal(true),
  marketingConsent: z.boolean().default(false),
});
