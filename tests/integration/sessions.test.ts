/**
 * FR-A4 "log out of all devices" (Better Auth `/revoke-sessions`) and the
 * demo lock on account-changing auth endpoints: demo accounts are shared by
 * every visitor, so one visitor must not sign everybody out.
 */
import { hashPassword } from "better-auth/crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEMO_USERS, getDemoPassword } from "../../server/auth/demo";
import { getSession } from "../../server/auth/session";
import { prisma } from "../../server/db/prisma";
import { callAuth, PASSWORD, signedInAs } from "./api-client";

function cookieOf(response: Response) {
  return response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .join("; ");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sign out of all devices", () => {
  it("ends every session of the account", async () => {
    const first = await signedInAs("client");
    const second = cookieOf(
      await callAuth("/sign-in/email", {
        email: first.email,
        password: PASSWORD,
      }),
    );
    for (const cookie of [first.cookie, second]) {
      expect(await getSession(new Headers({ cookie }))).not.toBeNull();
    }

    const revoke = await callAuth("/revoke-sessions", {}, second);
    expect(revoke.status).toBe(200);

    for (const cookie of [first.cookie, second]) {
      expect(await getSession(new Headers({ cookie }))).toBeNull();
    }
  });

  it("is refused for a shared demo account in demo mode", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    // The test database is seeded outside demo mode, so the demo account has
    // no password yet; add it as the demo seed does.
    const { id } = DEMO_USERS.client;
    await prisma.account.upsert({
      where: { id: `seed-account-${id}` },
      update: {},
      create: {
        id: `seed-account-${id}`,
        userId: id,
        providerId: "credential",
        accountId: id,
        password: await hashPassword(getDemoPassword(id)),
      },
    });
    const signIn = await callAuth("/sign-in/email", {
      email: DEMO_USERS.client.email,
      password: getDemoPassword(DEMO_USERS.client.id),
    });
    expect(signIn.status).toBe(200);
    const cookie = cookieOf(signIn);

    for (const path of ["/revoke-sessions", "/revoke-other-sessions"]) {
      const response = await callAuth(path, {}, cookie);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "DEMO_RESTRICTED" });
    }
    const changePassword = await callAuth(
      "/change-password",
      { currentPassword: "x", newPassword: "y".repeat(12) },
      cookie,
    );
    expect(changePassword.status).toBe(403);

    // The demo session itself still works.
    expect(await getSession(new Headers({ cookie }))).not.toBeNull();
  });
});
