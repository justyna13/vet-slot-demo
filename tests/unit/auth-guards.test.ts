import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AuthorizationError,
  REAUTHENTICATION_WINDOW_MS,
  requireOwnership,
  requireRecentAuthentication,
  requireRole,
  requireStaff,
  requireUser,
} from "../../server/auth/guards";
import type { AuthSession } from "../../server/auth/session";

vi.mock("../../server/auth/session", () => ({}));

function makeSession(
  overrides: {
    id?: string;
    role?: string;
    twoFactorEnabled?: boolean;
    twoFactorVerified?: boolean;
    createdAt?: Date;
  } = {},
): AuthSession {
  const now = new Date();
  return {
    user: {
      id: overrides.id ?? "user-1",
      role: overrides.role ?? "client",
      twoFactorEnabled: overrides.twoFactorEnabled ?? false,
      email: "user@example.test",
      emailVerified: true,
      name: "User",
      createdAt: now,
      updatedAt: now,
    },
    session: {
      id: "session-1",
      userId: overrides.id ?? "user-1",
      token: "token",
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: overrides.createdAt ?? now,
      updatedAt: now,
      twoFactorVerified: overrides.twoFactorVerified ?? false,
    },
  } as unknown as AuthSession;
}

function codeOf(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return `${error.status} ${error.code}`;
    }
    throw error;
  }
  return "allowed";
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("auth guards", () => {
  it("rejects anonymous users with 401", () => {
    expect(codeOf(() => requireUser(null))).toBe("401 UNAUTHENTICATED");
    expect(codeOf(() => requireStaff(null))).toBe("401 UNAUTHENTICATED");
  });

  it("checks roles", () => {
    const client = makeSession();
    expect(codeOf(() => requireRole(client, "client"))).toBe("allowed");
    expect(codeOf(() => requireRole(client, "reception", "admin"))).toBe(
      "403 FORBIDDEN",
    );
    expect(codeOf(() => requireStaff(client))).toBe("403 FORBIDDEN");
  });

  it("denies staff without two-factor enabled", () => {
    const reception = makeSession({ role: "reception" });
    expect(codeOf(() => requireStaff(reception))).toBe(
      "403 TWO_FACTOR_REQUIRED",
    );
  });

  it("denies staff whose session did not pass the second factor (e.g. Google sign-in)", () => {
    const admin = makeSession({ role: "admin", twoFactorEnabled: true });
    expect(codeOf(() => requireStaff(admin))).toBe("403 TWO_FACTOR_REQUIRED");
  });

  it("allows staff with a two-factor verified session", () => {
    const admin = makeSession({
      role: "admin",
      twoFactorEnabled: true,
      twoFactorVerified: true,
    });
    expect(codeOf(() => requireStaff(admin))).toBe("allowed");
    expect(codeOf(() => requireStaff(admin, ["admin"]))).toBe("allowed");

    const reception = makeSession({
      role: "reception",
      twoFactorEnabled: true,
      twoFactorVerified: true,
    });
    expect(codeOf(() => requireStaff(reception, ["admin"]))).toBe(
      "403 FORBIDDEN",
    );
  });

  it("lets demo staff skip two-factor only in demo mode", () => {
    const demoReception = makeSession({
      id: "seed-user-reception",
      role: "reception",
    });

    vi.stubEnv("DEMO_MODE", "false");
    expect(codeOf(() => requireStaff(demoReception))).toBe(
      "403 TWO_FACTOR_REQUIRED",
    );

    vi.stubEnv("DEMO_MODE", "true");
    expect(codeOf(() => requireStaff(demoReception))).toBe("allowed");
    expect(
      codeOf(() =>
        requireStaff(makeSession({ id: "someone-else", role: "reception" })),
      ),
    ).toBe("403 TWO_FACTOR_REQUIRED");
  });

  it("requires a recent sign-in for sensitive actions", () => {
    const now = Date.now();
    const fresh = makeSession({ createdAt: new Date(now - 60_000) });
    const stale = makeSession({
      createdAt: new Date(now - REAUTHENTICATION_WINDOW_MS - 1),
    });
    expect(codeOf(() => requireRecentAuthentication(fresh, now))).toBe(
      "allowed",
    );
    expect(codeOf(() => requireRecentAuthentication(stale, now))).toBe(
      "403 REAUTHENTICATION_REQUIRED",
    );
  });

  it("checks ownership", () => {
    const session = makeSession({ id: "owner" });
    expect(codeOf(() => requireOwnership(session, "owner"))).toBe("allowed");
    expect(codeOf(() => requireOwnership(session, "other"))).toBe(
      "403 FORBIDDEN",
    );
  });
});
