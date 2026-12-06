import { getLocale } from "next-intl/server";
import { cache } from "react";

import { redirect } from "@/i18n/navigation";
import type { Actor } from "@/server/auth/actor";
import {
  AuthorizationError,
  requireAdmin,
  requireStaff,
} from "@/server/auth/guards";
import { isDemoMode, isDemoUser } from "@/server/auth/demo";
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

type StaffGuard = (session: AuthSession) => AuthSession;

/**
 * Shared by the staff and admin guards: no session goes to the login page,
 * clients to their own area, and staff without a second factor in this
 * session to two-factor enrollment, or to verification when it is enabled.
 */
async function requireStaffSession(
  guard: StaffGuard,
  next: string | undefined,
  otherwise: () => Promise<never>,
): Promise<{ actor: Actor; session: AuthSession }> {
  const session = await getRequestSession();
  if (!session) return redirectTo("/login", next);
  if (session.user.role === "client") return redirectTo("/account");

  try {
    requireStaff(session);
  } catch (error) {
    if (
      error instanceof AuthorizationError &&
      error.code === "TWO_FACTOR_REQUIRED"
    ) {
      return redirectTo(
        session.user.twoFactorEnabled ? "/two-factor" : "/two-factor/enroll",
      );
    }
    if (error instanceof AuthorizationError) return redirectTo("/login");
    throw error;
  }

  try {
    guard(session);
  } catch (error) {
    if (error instanceof AuthorizationError) return otherwise();
    throw error;
  }

  try {
    return { actor: await resolveActor(session), session };
  } catch (error) {
    if (error instanceof AuthorizationError) return redirectTo("/login");
    throw error;
  }
}

/**
 * The reception area guard (reception and admins). Some staff services take
 * no actor (calendar, client search), so on pages this guard is their
 * authorization.
 *
 * @param next path of the current page, e.g. `/staff/clients`
 */
export const requireStaffActor = cache(
  (next?: string): Promise<{ actor: Actor; session: AuthSession }> =>
    requireStaffSession(requireStaff, next, () => redirectTo("/login")),
);

/**
 * The admin area guard. Reception is sent to its own area. The admin list
 * services take no actor, so on pages this guard is their authorization.
 * `demo` is true for the demo admin in demo mode, whose role changes are
 * refused by the server (ADR-019), so pages can disable those controls.
 *
 * @param next path of the current page, e.g. `/admin/doctors`
 */
export const requireAdminActor = cache(
  async (
    next?: string,
  ): Promise<{ actor: Actor; session: AuthSession; demo: boolean }> => {
    const result = await requireStaffSession(requireAdmin, next, () =>
      redirectTo(STAFF_HOME),
    );
    return {
      ...result,
      demo: isDemoMode() && isDemoUser(result.session.user.id),
    };
  },
);
