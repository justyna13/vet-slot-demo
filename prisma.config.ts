import "dotenv/config";
import { defineConfig } from "prisma/config";

// The direct (non-pooled) connection for migrate and seed: DIRECT_URL, or
// DATABASE_URL_UNPOOLED as set by the Neon integration of the Vercel
// Marketplace. `prisma generate` (run on install) needs no database, so a
// fresh clone without `.env` can install; migrate and seed commands fail
// with Prisma's own "datasource url" error when neither is set.
const directUrl =
  process.env.DIRECT_URL || process.env.DATABASE_URL_UNPOOLED || undefined;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  ...(directUrl ? { datasource: { url: directUrl } } : {}),
});
