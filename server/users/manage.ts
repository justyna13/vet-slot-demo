/**
 * User management for admins (plan section 8): the user list and account
 * bans. A ban ends every session at once and stops new ones on any sign-in
 * path (the session hook in `server/auth/index.ts`).
 */
import { z } from "zod";

import type { Prisma } from "../../generated/prisma/client";
import { UserRole } from "../../generated/prisma/enums";
import { pageSchema } from "../appointments/queries";
import { writeAudit } from "../audit";
import { assertNotDemoRestricted } from "../auth/demo";
import { requireAdmin, requireRecentAuthentication } from "../auth/guards";
import type { AuthSession } from "../auth/session";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { assertTargetIsMutable, type RequestMeta } from "./roles";

export const listUsersQuerySchema = z.object({
  /** Part of the e-mail or name, case-insensitive. */
  search: z.string().trim().min(1).max(100).optional(),
  role: z.enum(UserRole).optional(),
  banned: z.enum(["true", "false"]).optional(),
  ...pageSchema,
});

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  emailVerified: true,
  twoFactorEnabled: true,
  banned: true,
  banReason: true,
  banExpires: true,
  createdAt: true,
  profile: { select: { id: true, anonymizedAt: true } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function toUserDto(row: UserRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    emailVerified: row.emailVerified,
    twoFactorEnabled: row.twoFactorEnabled,
    banned: row.banned,
    banReason: row.banReason,
    banExpires: row.banExpires?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    clientId: row.profile?.id ?? null,
    anonymized: Boolean(row.profile?.anonymizedAt),
  };
}

export async function listUsers(
  rawQuery: z.input<typeof listUsersQuerySchema>,
) {
  const query = listUsersQuerySchema.parse(rawQuery);
  const where: Prisma.UserWhereInput = {
    ...(query.search
      ? {
          OR: [
            { email: { contains: query.search, mode: "insensitive" } },
            { name: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(query.role ? { role: query.role } : {}),
    ...(query.banned ? { banned: query.banned === "true" } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: userSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  return { total, items: rows.map(toUserDto) };
}

export const banUserSchema = z
  .object({
    reason: z.string().trim().min(1).max(200),
    /** ISO instant; omit for a ban until an admin lifts it. */
    expiresAt: z
      .union([z.iso.datetime({ offset: true }), z.date()])
      .transform((v) => new Date(v))
      .optional(),
  })
  .strict();

const banState = (row: UserRow) => {
  const dto = toUserDto(row);
  return {
    id: dto.id,
    banned: dto.banned,
    banReason: dto.banReason,
    banExpires: dto.banExpires,
  };
};

/**
 * Bans a user: sets the ban, deletes all their sessions and audits it, in
 * one transaction. Like a role change it needs a recent sign-in, and an
 * admin cannot ban themselves or a demo account.
 */
export async function banUser(
  session: AuthSession | null,
  targetUserId: string,
  rawInput: z.input<typeof banUserSchema>,
  meta: RequestMeta = {},
  now = new Date(),
) {
  const actor = requireRecentAuthentication(requireAdmin(session));
  assertTargetIsMutable(actor, targetUserId);
  assertNotDemoRestricted(actor.user.id);
  const input = banUserSchema.parse(rawInput);
  if (input.expiresAt && input.expiresAt <= now) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "The ban must end in the future.",
      {
        issues: [{ path: "expiresAt", code: "custom" }],
      },
    );
  }

  return prisma.$transaction(async (tx) => {
    if (!(await tx.user.findUnique({ where: { id: targetUserId } }))) {
      throw new ApiError(404, "NOT_FOUND");
    }
    const row = await tx.user.update({
      where: { id: targetUserId },
      data: {
        banned: true,
        banReason: input.reason,
        banExpires: input.expiresAt ?? null,
      },
      select: userSelect,
    });
    await tx.session.deleteMany({ where: { userId: targetUserId } });
    await writeAudit(tx, {
      actorId: actor.user.id,
      action: "user.banned",
      entity: "user",
      entityId: targetUserId,
      metadata: {
        reason: input.reason,
        expiresAt: input.expiresAt?.toISOString() ?? null,
      },
      ...meta,
    });
    return banState(row);
  });
}

/** Lifts a ban (idempotent), audited. */
export async function unbanUser(
  session: AuthSession | null,
  targetUserId: string,
  meta: RequestMeta = {},
) {
  const actor = requireRecentAuthentication(requireAdmin(session));
  assertTargetIsMutable(actor, targetUserId);
  assertNotDemoRestricted(actor.user.id);

  return prisma.$transaction(async (tx) => {
    if (!(await tx.user.findUnique({ where: { id: targetUserId } }))) {
      throw new ApiError(404, "NOT_FOUND");
    }
    const row = await tx.user.update({
      where: { id: targetUserId },
      data: { banned: false, banReason: null, banExpires: null },
      select: userSelect,
    });
    await writeAudit(tx, {
      actorId: actor.user.id,
      action: "user.unbanned",
      entity: "user",
      entityId: targetUserId,
      ...meta,
    });
    return banState(row);
  });
}
