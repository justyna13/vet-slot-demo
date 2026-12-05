-- Account ban by an admin (plan section 8, POST /admin/users/:id/ban).
-- Column names follow the Better Auth admin plugin, which is not enabled.
ALTER TABLE "user"
  ADD COLUMN "banned" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "ban_reason" TEXT,
  ADD COLUMN "ban_expires" TIMESTAMPTZ(3);
