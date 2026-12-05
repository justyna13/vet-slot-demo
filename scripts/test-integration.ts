import "dotenv/config";

import { spawn } from "node:child_process";
import { Client } from "pg";

function getTestDatabaseUrl(source: string) {
  const sourceUrl = new URL(source);
  const sourceDatabase = decodeURIComponent(sourceUrl.pathname.slice(1));

  if (!/^[a-zA-Z0-9_]+$/.test(sourceDatabase)) {
    throw new Error(
      "The database name must contain only letters, numbers, and underscores to derive an isolated integration-test database.",
    );
  }

  const testDatabase = `${sourceDatabase}_test`;

  if (testDatabase.length > 63) {
    throw new Error("The derived integration-test database name is too long.");
  }

  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${testDatabase}`;

  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = "/postgres";
  adminUrl.searchParams.delete("schema");

  return {
    adminUrl: adminUrl.toString(),
    testUrl: testUrl.toString(),
    testDatabase,
  };
}

async function ensureTestDatabase(adminUrl: string, databaseName: string) {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();

  try {
    const result = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [databaseName],
    );

    if (result.rowCount === 0) {
      await client.query(`CREATE DATABASE "${databaseName}"`);
    }
  } finally {
    await client.end();
  }
}

function runPnpm(args: string[], env: NodeJS.ProcessEnv) {
  return new Promise<number>((resolve, reject) => {
    const child = spawn("pnpm", args, {
      cwd: process.cwd(),
      env,
      stdio: "inherit",
    });

    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

async function runIntegrationTests() {
  const directUrl = process.env.DIRECT_URL;

  if (!directUrl) {
    throw new Error(
      "DIRECT_URL is required to run PostgreSQL integration tests.",
    );
  }

  const { adminUrl, testUrl, testDatabase } = getTestDatabaseUrl(directUrl);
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
