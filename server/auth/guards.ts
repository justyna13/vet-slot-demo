import { isDemoMode, isDemoUser } from "./demo";
import type { AuthSession } from "./session";

export type UserRole = "client" | "reception" | "admin";

export type AuthErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "TWO_FACTOR_REQUIRED"
  | "REAUTHENTICATION_REQUIRED";

export class AuthorizationError extends Error {
  constructor(
    public readonly status: 401 | 403,
    public readonly code: AuthErrorCode,
  ) {
    super(code);
    this.name = "AuthorizationError";
  }
}

/** Sensitive staff actions (role change) need a recent sign-in. */
export const REAUTHENTICATION_WINDOW_MS = 15 * 60 * 1000;

export function requireUser(session: AuthSession | null): AuthSession {
  if (!session) {
    throw new AuthorizationError(401, "UNAUTHENTICATED");
  }

  return session;
}

export function hasRole(session: AuthSession, roles: readonly UserRole[]) {
  return roles.includes(session.user.role as UserRole);
}

export function requireRole(
  session: AuthSession | null,
  ...roles: UserRole[]
): AuthSession {
  const actor = requireUser(session);

  if (!hasRole(actor, roles)) {
    throw new AuthorizationError(403, "FORBIDDEN");
  }

  return actor;
}

/**
 * Two-factor is satisfied only when it is enabled for the user AND the
 * current session was created by a second-factor verification. Demo staff
 * accounts are exempt, and only while DEMO_MODE=true.
 */
export function isTwoFactorSatisfied(session: AuthSession) {
  if (isDemoMode() && isDemoUser(session.user.id)) {
    return true;
  }

  return (
    session.user.twoFactorEnabled === true &&
    session.session.twoFactorVerified === true
  );
}

export function requireStaff(
  session: AuthSession | null,
  roles: readonly UserRole[] = ["reception", "admin"],
): AuthSession {
  const actor = requireRole(session, ...roles);

  if (!isTwoFactorSatisfied(actor)) {
    throw new AuthorizationError(403, "TWO_FACTOR_REQUIRED");
  }

  return actor;
}

export function requireAdmin(session: AuthSession | null) {
  return requireStaff(session, ["admin"]);
}

export function requireRecentAuthentication(
  session: AuthSession,
  now = Date.now(),
) {
  const signedInAt = new Date(session.session.createdAt).getTime();

  if (now - signedInAt > REAUTHENTICATION_WINDOW_MS) {
    throw new AuthorizationError(403, "REAUTHENTICATION_REQUIRED");
  }

  return session;
}

export function requireOwnership(
  session: AuthSession | null,
  ownerUserId: string,
): AuthSession {
  const actor = requireUser(session);

  if (actor.user.id !== ownerUserId) {
    throw new AuthorizationError(403, "FORBIDDEN");
  }

  return actor;
}
