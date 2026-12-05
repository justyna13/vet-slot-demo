/**
 * Client account created by reception (plan 7.9): no password, no
 * invitation. The client activates it later through "forgot password" or
 * Google with the same e-mail (ADR-004).
 *
 * Written with plain Prisma inside one transaction, consistent with the
 * Better Auth schema, instead of giving reception the admin plugin. Better
 * Auth's user-create hooks therefore do not run; this service does what
 * they would (role `client`, profile row) itself.
 */
import { z } from "zod";

import { Prisma } from "../../generated/prisma/client";
import { UserRole } from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import { isStaff, type Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";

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
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{6,20}$/),
  /** "The client gave consent to data processing (privacy policy)". */
  privacyConsent: z.literal(true),
  /** "The e-mail was read back to the client and confirmed". */
  emailReadBack: z.literal(true),
  marketingConsent: z.boolean().default(false),
});
export type CreateClientByStaffInput = z.input<
  typeof createClientByStaffSchema
>;

export type StaffCreatedClientDto = {
  id: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  emailVerified: boolean;
  createdByStaffId: string;
};

async function emailAlreadyRegistered(email: string): Promise<ApiError> {
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { role: true, profile: { select: { id: true } } },
  });
  // Point reception to the existing client; never reveal staff accounts' ids.
  const clientId =
    existing?.role === UserRole.client ? existing.profile?.id : undefined;
  return new ApiError(
    409,
    "EMAIL_ALREADY_REGISTERED",
    "An account with this e-mail already exists.",
    clientId ? { clientId } : undefined,
  );
}

export async function createClientByStaff(
  rawInput: CreateClientByStaffInput,
  actor: Actor,
  options: { now?: Date } = {},
): Promise<StaffCreatedClientDto> {
  if (!isStaff(actor)) throw new ApiError(403, "FORBIDDEN");
  const input = createClientByStaffSchema.parse(rawInput);
  const now = options.now ?? new Date();

  if (await prisma.user.findUnique({ where: { email: input.email } })) {
    throw await emailAlreadyRegistered(input.email);
  }

  try {
    const profile = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: `${input.firstName} ${input.lastName}`,
          email: input.email,
          emailVerified: false,
          role: UserRole.client,
        },
      });
      const created = await tx.clientProfile.create({
        data: {
          userId: user.id,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          privacyAcceptedAt: now,
          marketingConsent: input.marketingConsent,
          createdByStaffId: actor.userId,
          consentRecordedById: actor.userId,
        },
        include: { user: { select: { email: true, emailVerified: true } } },
      });
      await writeAudit(tx, {
        actorId: actor.userId,
        action: "client.created_by_staff",
        entity: "client_profiles",
        entityId: created.id,
        metadata: { userId: user.id, marketingConsent: input.marketingConsent },
      });
      return created;
    });

    return {
      id: profile.id,
      userId: profile.userId,
      firstName: profile.firstName!,
      lastName: profile.lastName!,
      email: profile.user.email,
      phone: profile.phone!,
      emailVerified: profile.user.emailVerified,
      createdByStaffId: actor.userId,
    };
  } catch (error) {
    // Two receptionists entering the same e-mail at once: the unique index decides.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw await emailAlreadyRegistered(input.email);
    }
    throw error;
  }
}
