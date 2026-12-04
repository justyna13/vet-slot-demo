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

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: DATABASE_URL });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
