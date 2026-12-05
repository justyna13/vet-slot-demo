import "dotenv/config";

import { prisma } from "../server/db/prisma";
import { seedDatabase } from "../server/demo/seed";
import { logger } from "../server/logger";

seedDatabase()
  .catch((error: unknown) => {
    logger.error({ err: error }, "Database seed failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
