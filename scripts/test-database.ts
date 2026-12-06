import { spawn } from "node:child_process";
import { Client } from "pg";

/**
 * Derives an isolated database next to the one in `source`, e.g.
 * `vet_slot` -> `vet_slot_test` (integration) or `vet_slot_e2e` (Playwright),
 * so tests never reset the development database.
 */
export function getTestDatabaseUrl(source: string, suffix: "test" | "e2e") {
  const sourceUrl = new URL(source);
  const sourceDatabase = decodeURIComponent(sourceUrl.pathname.slice(1));

  if (!/^[a-zA-Z0-9_]+$/.test(sourceDatabase)) {
    throw new Error(
      "The database name must contain only letters, numbers, and underscores to derive an isolated test database.",
    );
  }

  const testDatabase = `${sourceDatabase}_${suffix}`;

  if (testDatabase.length > 63) {
    throw new Error("The derived test database name is too long.");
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

export async function ensureTestDatabase(
  adminUrl: string,
  databaseName: string,
) {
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

export function runPnpm(args: string[], env: NodeJS.ProcessEnv) {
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
