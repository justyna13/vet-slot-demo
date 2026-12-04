import type { Prisma } from "../../generated/prisma/client";

export type AuditEntry = {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Prisma.InputJsonValue;
};

type AuditWriter = Pick<Prisma.TransactionClient, "auditLog">;

/** Writes an append-only audit row; pass the transaction client when inside one. */
export async function writeAudit(db: AuditWriter, entry: AuditEntry) {
  await db.auditLog.create({ data: entry });
}
