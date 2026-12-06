import { PrismaPg } from "@prisma/adapter-pg";

import { getServerEnv } from "../../lib/env";
import { PrismaClient } from "../../generated/prisma/client";

const { DATABASE_URL } = getServerEnv();

if (!DATABASE_URL) {
  throw new Error("DATABASE_URL must be configured before using Prisma.");
}

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

/**
 * Time limits (NFR-6, cold starts), enforced by the driver, so they also work through
 * Neon's transaction-mode pooler, which may reject a `statement_timeout`
 * startup parameter. A request fails with 503 UNAVAILABLE instead of hanging
 * (`isDatabaseUnavailable`). The query limit stops waiting but does not
 * cancel the statement on the server; it is generous because the demo reset
 * and the seed share this client.
 */
export const DATABASE_TIMEOUTS = {
  /** Covers a Neon compute waking up from scale-to-zero (a few seconds). */
  connectionTimeoutMillis: 10_000,
  query_timeout: 30_000,
} as const;

function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString: DATABASE_URL,
    ...DATABASE_TIMEOUTS,
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
