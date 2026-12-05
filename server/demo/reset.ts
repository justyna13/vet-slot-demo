/**
 * Demo reset (`POST /internal/demo/reset`, plan 9.5): empties every table
 * except the migration history and writes the seed again. Demo mode only.
 *
 * The audit log is emptied too: its append-only trigger fires on UPDATE and
 * DELETE, not on TRUNCATE. In a demo every row is sample data; a real
 * deployment never enables demo mode, so this path does not exist there.
 * Truncate and seed are two transactions: if the seed fails the database
 * stays empty until the next reset, which is logged.
 */
import { writeAudit } from "../audit";
import { isDemoMode } from "../auth/demo";
import { prisma } from "../db/prisma";
import { logger } from "../logger";
import { seedDatabase } from "./seed";

export async function resetDemoData() {
  if (!isDemoMode()) throw new Error("The demo reset needs DEMO_MODE=true.");

  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'
  `;
  const names = tables.map(({ tablename }) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(tablename)) {
      throw new Error(`Unexpected table name: ${tablename}`);
    }
    return `"${tablename}"`;
  });

  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${names.join(", ")} RESTART IDENTITY CASCADE`,
  );
  try {
    await seedDatabase();
  } catch (error) {
    logger.error({ err: error }, "Demo reset: seed failed after truncate");
    throw error;
  }
  await writeAudit(prisma, {
    actorId: null,
    action: "demo.reset",
    entity: "clinic_settings",
    entityId: "singleton",
    metadata: { tables: names.length },
  });
  return { tables: names.length };
}
