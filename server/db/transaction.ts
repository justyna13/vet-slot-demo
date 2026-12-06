/**
 * Interactive transactions that are retried when PostgreSQL aborts them
 * because of a write conflict or a deadlock (Prisma P2034, SQLSTATE 40001
 * or 40P01). Under heavy contention for one slot, concurrent bookings can
 * deadlock instead of failing cleanly; a retry then sees the committed
 * visit and fails with the expected 23P01 (SLOT_TAKEN).
 */
import type { Prisma } from "../../generated/prisma/client";
import { prisma } from "./prisma";

const MAX_ATTEMPTS = 3;

type TransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

export function isTransactionConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === "P2034" || code === "40001" || code === "40P01") return true;
  return (
    typeof message === "string" &&
    /\b(?:40001|40P01|deadlock detected)\b/.test(message)
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function transactionWithRetry<T>(
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(run, options);
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isTransactionConflict(error)) throw error;
      // Small random backoff so the retried transactions do not collide again.
      await pause(10 + Math.random() * 40 * attempt);
    }
  }
}
