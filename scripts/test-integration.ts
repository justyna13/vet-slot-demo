import "dotenv/config";

import {
  ensureTestDatabase,
  getTestDatabaseUrl,
  runPnpm,
} from "./test-database";

async function runIntegrationTests() {
  const directUrl = process.env.DIRECT_URL;

  if (!directUrl) {
    throw new Error(
      "DIRECT_URL is required to run PostgreSQL integration tests.",
    );
  }

  const { adminUrl, testUrl, testDatabase } = getTestDatabaseUrl(
    directUrl,
    "test",
  );
  await ensureTestDatabase(adminUrl, testDatabase);

  const testEnv: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: testUrl,
    DIRECT_URL: testUrl,
    NODE_ENV: "test",
  };
  const setupCommands = [
    ["exec", "prisma", "migrate", "reset", "--force"],
    ["exec", "prisma", "db", "seed"],
    ["exec", "prisma", "db", "seed"],
  ];

  for (const command of setupCommands) {
    const exitCode = await runPnpm(command, testEnv);
    if (exitCode !== 0) {
      process.exitCode = exitCode;
      return;
    }
  }

  const vitestArgs = process.argv.includes("--coverage")
    ? ["--config", "vitest.coverage.config.mts", "--coverage"]
    : ["--config", "vitest.integration.config.mts"];

  process.exitCode = await runPnpm(
    ["exec", "vitest", "run", ...vitestArgs],
    testEnv,
  );
}

runIntegrationTests().catch((error: unknown) => {
  console.error("PostgreSQL integration test setup failed:", error);
  process.exitCode = 1;
});
