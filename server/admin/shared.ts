/**
 * Helpers shared by the admin services: every mutation runs in one
 * transaction together with its audit entry (Stage 7 AC: "every admin
 * mutation writes an audit entry").
 */
import { z } from "zod";

import type { Prisma } from "../../generated/prisma/client";
import { writeAudit } from "../audit";
import type { Actor } from "../auth/actor";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";

export type Tx = Prisma.TransactionClient;
export type RequestMeta = { ip?: string | null; userAgent?: string | null };
export type AdminContext = { actor: Actor; meta?: RequestMeta };

export const id = z.string().min(1).max(64);
/** Stable identifiers such as visit type and specialization codes. */
export const code = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,39}$/, "Expected lower_snake_case (2-40 chars)");
/** ISO 8601 instant; a Date passes too, so parsing twice is harmless. */
export const instant = z
  .union([z.iso.datetime({ offset: true }), z.date()])
  .transform((v) => new Date(v));

/** A PATCH body: every field optional, unknown fields rejected, not empty. */
export function patchOf<T extends z.ZodRawShape>(shape: T) {
  return z
    .object(shape)
    .partial()
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
      message: "Nothing to update.",
    });
}

export function notFound(what: string) {
  return new ApiError(404, "NOT_FOUND", `${what} not found.`);
}

export function invalid(path: string, message: string) {
  return new ApiError(400, "VALIDATION_ERROR", message, {
    issues: [{ path, code: "custom" }],
  });
}

type AuditedResult<T> = {
  result: T;
  entityId: string;
  metadata?: Prisma.InputJsonValue;
};

/** Runs `work` and writes its audit entry in the same transaction. */
export function auditedWrite<T>(
  context: AdminContext,
  audit: { action: string; entity: string },
  work: (tx: Tx) => Promise<AuditedResult<T>>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const { result, entityId, metadata } = await work(tx);
    await writeAudit(tx, {
      actorId: context.actor.userId,
      ...audit,
      entityId,
      metadata,
      ip: context.meta?.ip ?? null,
      userAgent: context.meta?.userAgent ?? null,
    });
    return result;
  });
}

const comparable = (value: unknown) =>
  value instanceof Date ? value.toISOString() : (value ?? null);

/** `{ field: { from, to } }` for the fields of `patch` whose value changes. */
export function changesOf(
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
): Prisma.InputJsonObject {
  const changes: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, to] of Object.entries(patch)) {
    if (to === undefined) continue;
    const from = comparable(before[key]);
    const next = comparable(to);
    if (JSON.stringify(from) !== JSON.stringify(next)) {
      changes[key] = { from, to: next } as Prisma.InputJsonValue;
    }
  }
  return { changes };
}
