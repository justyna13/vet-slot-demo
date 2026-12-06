"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { auth } from "@/server/auth";
import { DEMO_USERS, getDemoPassword, isDemoMode } from "@/server/auth/demo";

const demoRoleSchema = z.enum(["client", "reception", "admin"]);

const destinations = {
  client: "/account",
  reception: "/staff",
  admin: "/admin",
} as const;

/**
 * One-click demo sign-in (plan 9.5); refused unless DEMO_MODE=true.
 *
 * Returns where to go instead of redirecting: a redirect from a Server
 * Action renders the target in-process, without the proxy's locale rewrite,
 * and so ends on a 404 for unprefixed paths like `/account`.
 */
export async function signInAsDemo(
  role: unknown,
): Promise<{ destination: (typeof destinations)[keyof typeof destinations] }> {
  if (!isDemoMode()) {
    throw new Error("Demo mode is disabled.");
  }

  const demoRole = demoRoleSchema.parse(role);
  const user = DEMO_USERS[demoRole];

  await auth.api.signInEmail({
    body: { email: user.email, password: getDemoPassword(user.id) },
    headers: await headers(),
  });

  return { destination: destinations[demoRole] };
}
