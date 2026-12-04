import { prisma } from "../db/prisma";
import { RateLimitedError } from "./errors";

export type RateLimitRule = {
  /** Distinguishes limits in the shared `rate_limits` table. */
  name: string;
  windowSeconds: number;
  max: number;
};

const KEY_PREFIX = "app:";

/**
 * Fixed-window counter stored in PostgreSQL, so that serverless instances
 * share it. Shares the `rate_limits` table with Better Auth (whose keys are
 * never prefixed with `app:`). One atomic upsert per call.
 */
export async function consumeRateLimit(
  rule: RateLimitRule,
  subject: string,
  now = Date.now(),
) {
  const key = `${KEY_PREFIX}${rule.name}:${subject}`;
  const windowMs = rule.windowSeconds * 1000;
  const rows = await prisma.$queryRaw<
    { count: number; last_request: bigint }[]
  >`
    INSERT INTO "rate_limits" ("id", "key", "count", "last_request")
    VALUES (${crypto.randomUUID()}, ${key}, 1, ${BigInt(now)})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN ${BigInt(now)} - "rate_limits"."last_request" >= ${BigInt(windowMs)} THEN 1
        ELSE "rate_limits"."count" + 1
      END,
      "last_request" = CASE
        WHEN ${BigInt(now)} - "rate_limits"."last_request" >= ${BigInt(windowMs)} THEN ${BigInt(now)}
        ELSE "rate_limits"."last_request"
      END
    RETURNING "count", "last_request"
  `;
  const row = rows[0];

  if (row && row.count > rule.max) {
    const resetAt = Number(row.last_request) + windowMs;
    throw new RateLimitedError(Math.max(1, Math.ceil((resetAt - now) / 1000)));
  }
}
