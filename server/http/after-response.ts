import { after } from "next/server";

import { getServerEnv } from "../../lib/env";
import { logger } from "../logger";

/**
 * Runs `task` after the response is sent (Next.js `after`). Best-effort by
 * design: callers use it only to speed up work that is already durable,
 * e.g. sending e-mails whose outbox rows were committed; the cron run picks
 * up anything this misses. Skipped in tests, where handlers are called
 * without a Next.js request scope and background work would race the
 * tests that drive the sender themselves.
 */
export function afterResponse(name: string, task: () => Promise<unknown>) {
  if (getServerEnv().NODE_ENV === "test") return;
  const run = async () => {
    try {
      await task();
    } catch (error) {
      logger.warn(
        { task: name, err: error instanceof Error ? error.message : error },
        "After-response task failed",
      );
    }
  };
  try {
    after(run);
  } catch {
    // Outside a request scope (e.g. a script): run it now, unawaited.
    void run();
  }
}
