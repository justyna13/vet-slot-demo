import { createHmac } from "node:crypto";

import { getServerEnv } from "../../lib/env";
import { ApiError } from "../http/errors";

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

/**
 * Demo staff must not escape the demo (plan 9.5): in demo mode they cannot
 * change roles or reset two-factor, otherwise a visitor could make their own
 * account an admin. Configuration changes and bans of other accounts stay
 * open; the reset endpoint restores the data (ADR-019).
 */
export function assertNotDemoRestricted(userId: string) {
  if (isDemoMode() && isDemoUser(userId)) {
    throw new ApiError(403, "FORBIDDEN", "Not available in the demo.", {
      reason: "DEMO_RESTRICTED",
    });
  }
}

/**
 * Better Auth endpoints that change a demo account's sign-in or sessions.
 * Demo accounts are shared by every visitor, so in demo mode these would
 * let one visitor sign everybody out (revoke sessions), break the one-click
 * sign-in (password, e-mail) or lock staff behind a second factor. They are
 * refused for demo accounts even when called directly, without the UI.
 */
export const DEMO_LOCKED_AUTH_PATHS: ReadonlySet<string> = new Set([
  "/change-email",
  "/change-password",
  "/delete-user",
  "/link-social",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/set-password",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/two-factor/disable",
  "/two-factor/enable",
  "/two-factor/generate-backup-codes",
]);
