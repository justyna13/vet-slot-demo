import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Unit + integration tests in one run, so domain coverage counts both.
 * Run through `pnpm test:coverage`, which prepares the test database.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    clearMocks: true,
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      // Domain code only (plan section 13: >= 85% lines); not auth/http/db.
      include: [
        "server/time/**",
        "server/availability/**",
        "server/appointments/**",
        "server/clients/**",
        "server/pets/**",
        "server/reminders/**",
        "server/catalog/**",
        "server/staff/**",
        "server/admin/**",
        "server/vaccinations/**",
        "server/api/**",
      ],
      reporter: ["text", "html"],
      thresholds: { lines: 85 },
    },
  },
});
