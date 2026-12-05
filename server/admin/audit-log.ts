/** Audit log viewer (`GET /admin/audit-log`), newest first. */
import { z } from "zod";

import type { Prisma } from "../../generated/prisma/client";
import { pageSchema } from "../appointments/queries";
import { prisma } from "../db/prisma";

const text = z.string().trim().min(1).max(100);

export const auditLogQuerySchema = z.object({
  /** Exact action, e.g. `pet.read`, or a prefix ending with a dot: `user.`. */
  action: text.optional(),
  entity: text.optional(),
  entityId: text.optional(),
  actorId: text.optional(),
  /** ISO instants; `from` inclusive, `to` exclusive. */
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  ...pageSchema,
});

export async function listAuditLog(
  rawQuery: z.input<typeof auditLogQuerySchema>,
) {
  const query = auditLogQuerySchema.parse(rawQuery);
  const where: Prisma.AuditLogWhereInput = {
    ...(query.action
      ? {
          action: query.action.endsWith(".")
            ? { startsWith: query.action }
            : query.action,
        }
      : {}),
    ...(query.entity ? { entity: query.entity } : {}),
    ...(query.entityId ? { entityId: query.entityId } : {}),
    ...(query.actorId ? { actorId: query.actorId } : {}),
    ...(query.from || query.to
      ? {
          createdAt: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lt: new Date(query.to) } : {}),
          },
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { email: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    total,
    items: rows.map((row) => ({
      id: row.id,
      actorId: row.actorId,
      actorEmail: row.actor?.email ?? null,
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      ip: row.ip,
      userAgent: row.userAgent,
      metadata: row.metadata,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}
