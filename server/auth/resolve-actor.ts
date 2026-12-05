import { prisma } from "../db/prisma";
import type { Actor, ActorRole } from "./actor";
import { AuthorizationError } from "./guards";
import type { AuthSession } from "./session";

/**
 * Turns a verified session into the `Actor` passed to domain services.
 * Clients get their own client profile id; a client without an active
 * (not anonymised) profile is not allowed to act.
 */
export async function resolveActor(session: AuthSession): Promise<Actor> {
  const role = session.user.role as ActorRole;
  if (role !== "client") return { userId: session.user.id, role };

  const profile = await prisma.clientProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true, anonymizedAt: true },
  });
  if (!profile || profile.anonymizedAt) {
    throw new AuthorizationError(403, "FORBIDDEN");
  }
  return { userId: session.user.id, role, clientId: profile.id };
}
