import { getLocale } from "next-intl/server";
import { cache } from "react";

import { redirect } from "@/i18n/navigation";
import type { Actor } from "@/server/auth/actor";
import { AuthorizationError } from "@/server/auth/guards";
import { resolveActor } from "@/server/auth/resolve-actor";
import type { AuthSession } from "@/server/auth/session";

import { getRequestSession } from "./auth-server";

/**
 * Data Access Layer for pages (plan 9.2, ADR-018). Server Components read
 * through `server/` services with the actor returned here. Layouts only use
 * `getCurrentUser()` for display: they do not re-render on client
 * navigation, so every page calls a `require*` helper itself.
 */

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: "client" | "reception" | "admin";
  emailVerified: boolean;
};

/** The signed-in user for shell UI (header, menus), or `null`. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getRequestSession();
  if (!session) return null;

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role: session.user.role as CurrentUser["role"],
    emailVerified: session.user.emailVerified,
  };
});

async function redirectTo(href: string, next?: string): Promise<never> {
  const locale = await getLocale();
  return redirect({
    href: next ? { pathname: href, query: { next } } : href,
    locale,
  });
}

const STAFF_HOME = "/staff";

/**
 * The client area guard. No session: to the login page (back to `next`
 * afterwards). Staff: to their own area. A client whose profile is missing
 * or anonymised cannot act and is sent to the login page as well.
 *
 * @param next path of the current page, e.g. `/account/pets`
 */
export const requireClientActor = cache(
  async (next?: string): Promise<{ actor: Actor; session: AuthSession }> => {
    const session = await getRequestSession();
    if (!session) return redirectTo("/login", next);
    if (session.user.role !== "client") return redirectTo(STAFF_HOME);

    try {
      return { actor: await resolveActor(session), session };
    } catch (error) {
      if (error instanceof AuthorizationError) return redirectTo("/login");
      throw error;
    }
  },
);
