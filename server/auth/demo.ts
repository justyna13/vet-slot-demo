import { createHmac } from "node:crypto";

import { getServerEnv } from "../../lib/env";

/**
 * Demo mode (plan 9.5). Dedicated seeded accounts can be entered with one
 * click on the login page. Their password is derived from the server secret,
 * so it is never stored in the repository or sent to the browser.
 */
export const DEMO_USERS = {
  admin: { id: "seed-user-admin", email: "demo-admin@vetslot.local" },
  reception: {
    id: "seed-user-reception",
    email: "demo-reception@vetslot.local",
  },
  client: { id: "seed-user-client-1", email: "anna.kowalska@vetslot.local" },
} as const;

export type DemoRole = keyof typeof DEMO_USERS;

const demoUserIds: ReadonlySet<string> = new Set(
  Object.values(DEMO_USERS).map((user) => user.id),
);

export function isDemoMode() {
  return getServerEnv().DEMO_MODE === "true";
}

export function isDemoUser(userId: string) {
  return demoUserIds.has(userId);
}

export function getDemoPassword(userId: string) {
  const { BETTER_AUTH_SECRET } = getServerEnv();

  if (!BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is required to derive demo passwords.");
  }

  return createHmac("sha256", BETTER_AUTH_SECRET)
    .update(`vetslot-demo:${userId}`)
    .digest("base64url");
}
