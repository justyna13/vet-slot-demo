/** Admin statistics and the audit log (plan section 8, "Admin"). */
import { z } from "zod";

import { listAuditLog, auditLogQuerySchema } from "../../admin/audit-log";
import { getStats, statsQuerySchema } from "../../admin/stats";
import { endpoint } from "../endpoint";
import { paginated } from "../schemas";

const admin = {
  auth: "staff",
  roles: ["admin"],
  tag: "Admin",
  rateLimit: { name: "admin-read", windowSeconds: 60, max: 300 },
} as const;

const rate = z.number().nullable();

export const getAdminStats = endpoint({
  ...admin,
  method: "GET",
  path: "/admin/stats",
  summary:
    "Visits, status rates, top visit types and occupancy for clinic-local dates (max 366 days)",
  query: statsQuerySchema,
  response: z.object({
    from: z.string(),
    to: z.string(),
    totals: z.object({
      appointments: z.number().int(),
      confirmed: z.number().int(),
      completed: z.number().int(),
      cancelled: z.number().int(),
      noShow: z.number().int(),
    }),
    /** cancelled / all visits; null without visits. */
    cancellationRate: rate,
    /** no_show / (completed + no_show); null when none took place. */
    noShowRate: rate,
    occupancy: z.object({
      bookedMinutes: z.number().int(),
      availableMinutes: z.number().int(),
      rate,
    }),
    doctors: z.array(
      z.object({
        id: z.string(),
        displayName: z.string(),
        appointments: z.number().int(),
        bookedMinutes: z.number().int(),
        availableMinutes: z.number().int(),
        occupancyRate: rate,
      }),
    ),
    topVisitTypes: z.array(
      z.object({
        visitTypeId: z.string(),
        code: z.string(),
        appointments: z.number().int(),
      }),
    ),
    perDay: z.array(
      z.object({
        date: z.string(),
        appointments: z.number().int(),
        cancelled: z.number().int(),
      }),
    ),
  }),
  handler: ({ query }) => getStats(query),
});

export const getAuditLog = endpoint({
  ...admin,
  method: "GET",
  path: "/admin/audit-log",
  summary:
    "Audit entries, newest first, filtered by action, entity, actor and time",
  query: auditLogQuerySchema,
  response: paginated(
    z.object({
      id: z.string(),
      actorId: z.string().nullable(),
      actorEmail: z.string().nullable(),
      action: z.string(),
      entity: z.string(),
      entityId: z.string(),
      ip: z.string().nullable(),
      userAgent: z.string().nullable(),
      metadata: z.unknown(),
      createdAt: z.string(),
    }),
  ),
  handler: ({ query }) => listAuditLog(query),
});
