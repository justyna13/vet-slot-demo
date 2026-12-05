import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    clearMocks: true,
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
      ],
      reporter: ["text", "html"],
      thresholds: { lines: 85 },
    },
  },
});
