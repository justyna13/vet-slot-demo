import { z } from "zod";

import { UserRole } from "../../generated/prisma/enums";
import { writeAudit } from "../audit";
import { assertNotDemoRestricted, isDemoMode, isDemoUser } from "../auth/demo";
import {
  AuthorizationError,
  requireAdmin,
  requireRecentAuthentication,
} from "../auth/guards";
import type { AuthSession } from "../auth/session";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";

export const roleSchema = z.enum(["client", "reception", "admin"]);

export type RequestMeta = { ip?: string | null; userAgent?: string | null };

/** An admin never changes their own account, nor a demo account in demo mode. */
export function assertTargetIsMutable(
  actor: AuthSession,
  targetUserId: string,
) {
  if (actor.user.id === targetUserId) {
    throw new AuthorizationError(403, "FORBIDDEN");
  }

  if (isDemoMode() && isDemoUser(targetUserId)) {
    throw new AuthorizationError(403, "FORBIDDEN");
  }
}

/**
 * Only an admin can assign roles (plan section 3). Requires a recent sign-in,
 * revokes the target's sessions so the new role and its two-factor rule
 * apply immediately, and is audited in the same transaction.
 */
export async function setUserRole(
  session: AuthSession | null,
  targetUserId: string,
  role: z.infer<typeof roleSchema>,
  meta: RequestMeta = {},
) {
  const actor = requireRecentAuthentication(requireAdmin(session));
  assertTargetIsMutable(actor, targetUserId);
  assertNotDemoRestricted(actor.user.id);

  return prisma.$transaction(async (transaction) => {
    const target = await transaction.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, role: true },
    });

    if (!target) {
      throw new ApiError(404, "NOT_FOUND");
    }

    if (target.role !== role) {
      await transaction.user.update({
        where: { id: target.id },
        data: { role: UserRole[role] },
      });
      await transaction.session.deleteMany({ where: { userId: target.id } });

      if (role === "client") {
        await transaction.clientProfile.createMany({
          data: [{ userId: target.id }],
          skipDuplicates: true,
        });
      }

      await writeAudit(transaction, {
        actorId: actor.user.id,
        action: "user.role_changed",
        entity: "user",
        entityId: target.id,
        metadata: { from: target.role, to: role },
        ...meta,
      });
    }

    return { id: target.id, role };
  });
}

/** Admin resets another staff member's two-factor (plan 9.3), audited. */
export async function resetStaffTwoFactor(
  session: AuthSession | null,
  targetUserId: string,
  meta: RequestMeta = {},
) {
  const actor = requireAdmin(session);
  assertTargetIsMutable(actor, targetUserId);
  assertNotDemoRestricted(actor.user.id);

  await prisma.$transaction(async (transaction) => {
    const target = await transaction.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, role: true },
    });

    if (!target || target.role === UserRole.client) {
      throw new ApiError(404, "NOT_FOUND");
    }

    await transaction.twoFactor.deleteMany({ where: { userId: target.id } });
    await transaction.user.update({
      where: { id: target.id },
      data: { twoFactorEnabled: false },
    });
    await transaction.session.deleteMany({ where: { userId: target.id } });
    await writeAudit(transaction, {
      actorId: actor.user.id,
      action: "user.two_factor_reset",
      entity: "user",
      entityId: target.id,
      ...meta,
    });
  });
}
