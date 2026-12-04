import { prisma } from "../db/prisma";
import { auth } from "./index";

export type AuthSession = NonNullable<
  Awaited<ReturnType<typeof auth.api.getSession>>
>;

const MINUTE = 60 * 1000;

/** Staff sessions: 8 h absolute lifetime, 30 min idle timeout (plan 9.1). */
export const STAFF_SESSION_POLICY = {
  absoluteMs: 8 * 60 * MINUTE,
  idleMs: 30 * MINUTE,
  touchAfterMs: 5 * MINUTE,
} as const;

export function isStaffRole(role: unknown) {
  return role === "reception" || role === "admin";
}

export function isStaffSessionExpired(
  session: Pick<AuthSession["session"], "createdAt" | "updatedAt">,
  now = Date.now(),
) {
  return (
    now - new Date(session.createdAt).getTime() >
      STAFF_SESSION_POLICY.absoluteMs ||
    now - new Date(session.updatedAt).getTime() > STAFF_SESSION_POLICY.idleMs
  );
}

/**
 * Verifies the session server-side against the database (never trusts the
 * cookie alone). Better Auth's sliding refresh is disabled here, so that the
 * staff idle timeout is evaluated on the stored `updatedAt` before it is
 * touched again.
 */
export async function getSession(
  headers: Headers,
): Promise<AuthSession | null> {
  const session = await auth.api.getSession({
    headers,
    query: { disableRefresh: true },
  });

  if (!session || !isStaffRole(session.user.role)) {
    return session;
  }

  const now = Date.now();

  if (isStaffSessionExpired(session.session, now)) {
    await prisma.session.deleteMany({ where: { id: session.session.id } });
    return null;
  }

  if (
    now - new Date(session.session.updatedAt).getTime() >
    STAFF_SESSION_POLICY.touchAfterMs
  ) {
    await prisma.session.update({
      where: { id: session.session.id },
      data: { updatedAt: new Date(now) },
    });
  }

  return session;
}
