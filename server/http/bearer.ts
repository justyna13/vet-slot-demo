/** Bearer secrets of the internal endpoints (cron, demo reset). */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * True when the request carries `Authorization: Bearer <expected>`. Both
 * sides are hashed first, so the comparison takes constant time whatever
 * the lengths. An unset secret never matches (fail closed).
 */
export function hasBearerSecret(
  request: Request,
  expected: string | undefined,
): boolean {
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  return timingSafeEqual(digest(match[1]), digest(expected));
}
