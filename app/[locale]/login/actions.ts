"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { auth } from "@/server/auth";
import { DEMO_USERS, getDemoPassword, isDemoMode } from "@/server/auth/demo";

const demoRoleSchema = z.enum(["client", "reception", "admin"]);

const destinations = {
  client: "/account",
  reception: "/staff",
  admin: "/admin",
} as const;

/** One-click demo sign-in (plan 9.5); refused unless DEMO_MODE=true. */
export async function signInAsDemo(formData: FormData) {
  if (!isDemoMode()) {
    throw new Error("Demo mode is disabled.");
  }

  const role = demoRoleSchema.parse(formData.get("role"));
  const user = DEMO_USERS[role];

  await auth.api.signInEmail({
    body: { email: user.email, password: getDemoPassword(user.id) },
    headers: await headers(),
  });

  redirect({ href: destinations[role], locale: await getLocale() });
}
