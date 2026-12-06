import { ensureTestDatabase, runPnpm } from "../../scripts/test-database";

import { getE2eDatabase, getE2eServerEnv } from "./support/env";

/** Fresh, deterministic data for every run: reset `<db>_e2e` and seed it. */
export default async function globalSetup() {
  const { adminUrl, testDatabase } = getE2eDatabase();
  await ensureTestDatabase(adminUrl, testDatabase);

  const env = { ...process.env, ...getE2eServerEnv() };
  for (const command of [
    ["exec", "prisma", "migrate", "reset", "--force"],
    ["exec", "prisma", "db", "seed"],
  ]) {
    const exitCode = await runPnpm(command, env);
    if (exitCode !== 0) {
      throw new Error(`E2E database setup failed: pnpm ${command.join(" ")}`);
    }
  }
}
