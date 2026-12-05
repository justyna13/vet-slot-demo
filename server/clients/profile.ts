/** The signed-in client's own profile (`GET /me`, `PATCH /me`). */
import { z } from "zod";

import { writeAudit } from "../audit";
import type { Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";

const name = z.string().trim().min(1).max(100);

export const updateProfileSchema = z
  .object({
    firstName: name,
    lastName: name,
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{6,20}$/),
    marketingConsent: z.boolean(),
  })
  .partial()
  .strict();
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;

function requireClient(actor: Actor): string {
  if (actor.role !== "client" || !actor.clientId) {
    throw new ApiError(403, "FORBIDDEN");
  }
  return actor.clientId;
}

async function load(clientId: string) {
  const profile = await prisma.clientProfile.findUniqueOrThrow({
    where: { id: clientId },
    include: { user: { select: { email: true, emailVerified: true } } },
  });
  const filled = (v: string | null) => !!v && v.trim().length > 0;
  return {
    id: profile.id,
    email: profile.user.email,
    emailVerified: profile.user.emailVerified,
    firstName: profile.firstName,
    lastName: profile.lastName,
    phone: profile.phone,
    marketingConsent: profile.marketingConsent,
    privacyAcceptedAt: profile.privacyAcceptedAt?.toISOString() ?? null,
    /** Booking needs first name, last name and phone (plan 7.3). */
    profileComplete:
      filled(profile.firstName) &&
      filled(profile.lastName) &&
      filled(profile.phone),
  };
}

export type ProfileDto = Awaited<ReturnType<typeof load>>;

export function getOwnProfile(actor: Actor): Promise<ProfileDto> {
  return load(requireClient(actor));
}

export async function updateOwnProfile(
  actor: Actor,
  rawInput: UpdateProfileInput,
): Promise<ProfileDto> {
  const clientId = requireClient(actor);
  const input = updateProfileSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    await tx.clientProfile.update({ where: { id: clientId }, data: input });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "client.profile_updated",
      entity: "client_profiles",
      entityId: clientId,
      metadata: { fields: Object.keys(input) },
    });
  });
  return load(clientId);
}
