import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DELETE as resetTwoFactorRoute } from "../../app/api/v1/admin/users/[id]/two-factor/route";
import { PATCH as changeRoleRoute } from "../../app/api/v1/admin/users/[id]/role/route";
import { auth } from "../../server/auth";
import { getSession } from "../../server/auth/session";
import { prisma } from "../../server/db/prisma";
import { testOutbox } from "../../server/email/sender";
import { RateLimitedError } from "../../server/http/errors";
import { consumeRateLimit } from "../../server/http/rate-limit";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "correct-horse-battery";
const runId = randomUUID().slice(0, 8);
let ipCounter = 0;

function nextIp() {
  ipCounter += 1;
  return `10.${Math.floor(ipCounter / 250)}.${ipCounter % 250}.${(Number.parseInt(runId, 16) % 250) + 1}`;
}

function emailFor(label: string) {
  return `${label}-${runId}@example.test`;
}

type CallOptions = {
  method?: "GET" | "POST";
  body?: unknown;
  cookie?: string;
  ip?: string;
};

async function callAuth(path: string, options: CallOptions = {}) {
  const headers = new Headers({
    origin: ORIGIN,
    "x-forwarded-for": options.ip ?? nextIp(),
  });

  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }

  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }

  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: options.method ?? "POST",
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
}

/** Merges Set-Cookie headers into a Cookie header (deleted cookies dropped). */
function mergeCookies(previous: string | undefined, response: Response) {
  const jar = new Map<string, string>();

  for (const part of previous?.split("; ").filter(Boolean) ?? []) {
    const [name, ...value] = part.split("=");
    jar.set(name!, value.join("="));
  }

  for (const header of response.headers.getSetCookie()) {
    const [pair, ...attributes] = header.split(";");
    const [name, ...value] = pair!.split("=");
    const expired = attributes.some((attribute) =>
      /max-age=0/i.test(attribute.trim()),
    );

    if (expired || value.join("=") === "") {
      jar.delete(name!.trim());
    } else {
      jar.set(name!.trim(), value.join("="));
    }
  }

  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

function base32Decode(input: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";

  for (const char of input.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }

  const bytes = [];

  for (let index = 0; index + 8 <= bits.length; index += 8) {
    bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  }

  return Buffer.from(bytes);
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as an authenticator app would. */
function totp(secretBase32: string, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const hmac = createHmac("sha1", base32Decode(secretBase32))
    .update(counter)
    .digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

async function createVerifiedUser(
  label: string,
  role: "client" | "reception" | "admin",
) {
  const email = emailFor(label);
  const response = await callAuth("/sign-up/email", {
    body: { name: label, email, password: PASSWORD },
  });
  expect(response.status).toBe(200);

  const user = await prisma.user.update({
    where: { email },
    data: { emailVerified: true, role },
  });

  return { id: user.id, email };
}

async function signIn(email: string, password = PASSWORD) {
  const response = await callAuth("/sign-in/email", {
    body: { email, password },
  });
  return { response, cookie: mergeCookies(undefined, response) };
}

/** Enrolls TOTP for a signed-in user; returns the secret and the upgraded cookie. */
async function enrollTwoFactor(cookie: string) {
  const enable = await callAuth("/two-factor/enable", {
    cookie,
    body: { password: PASSWORD, method: "totp" },
  });
  expect(enable.status).toBe(200);
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = new URL(totpURI).searchParams.get("secret")!;

  const verify = await callAuth("/two-factor/verify-totp", {
    cookie,
    body: { code: totp(secret) },
  });
  expect(verify.status).toBe(200);

  return { secret, cookie: mergeCookies(cookie, verify) };
}

async function sessionFor(cookie: string) {
  return getSession(new Headers({ cookie }));
}

function callRoute(
  handler: (
    request: Request,
    context: { params: Promise<Record<string, string>> },
  ) => Promise<Response>,
  method: string,
  targetId: string,
  options: { cookie?: string; body?: unknown; origin?: string } = {},
) {
  const headers = new Headers({ origin: options.origin ?? ORIGIN });

  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }

  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }

  return handler(
    new Request(`${ORIGIN}/api/v1/admin/users/${targetId}`, {
      method,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    { params: Promise.resolve({ id: targetId }) },
  );
}

beforeAll(() => {
  // Read e-mails from the in-memory outbox even when a local .env points
  // SMTP_URL at Mailpit; the sender reads the env on every send.
  vi.stubEnv("SMTP_URL", "");
  testOutbox.length = 0;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("self-registration", () => {
  it("creates a client with a profile and ignores a role sent by the client", async () => {
    const email = emailFor("register");
    const response = await callAuth("/sign-up/email", {
      body: { name: "New Client", email, password: PASSWORD, role: "admin" },
    });
    expect(response.status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { profile: true },
    });
    expect(user.role).toBe("client");
    expect(user.emailVerified).toBe(false);
    expect(user.profile?.privacyAcceptedAt).toBeInstanceOf(Date);
    expect(testOutbox.some((message) => message.to === email)).toBe(true);
  });

  it("does not let an unverified client sign in", async () => {
    const email = emailFor("unverified");
    await callAuth("/sign-up/email", {
      body: { name: "U", email, password: PASSWORD },
    });

    const { response } = await signIn(email);
    expect(response.status).toBe(403);
  });

  it("rejects role escalation through update-user", async () => {
    const user = await createVerifiedUser("escalate", "client");
    const { cookie } = await signIn(user.email);

    const response = await callAuth("/update-user", {
      cookie,
      body: { role: "admin" },
    });
    expect(response.status).toBe(400);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(stored.role).toBe("client");
  });
});

describe("account created by reception (plan 7.9)", () => {
  it("cannot sign in before activation and is activated by password reset", async () => {
    const email = emailFor("walk-in");
    const user = await prisma.user.create({
      data: {
        name: "Walk In",
        email,
        emailVerified: false,
        role: "client",
        profile: {
          create: {
            createdByStaffId: "seed-user-reception",
            consentRecordedById: "seed-user-reception",
            privacyAcceptedAt: new Date(),
          },
        },
      },
    });

    const before = await signIn(email, PASSWORD);
    expect(before.response.status).toBe(401);

    const request = await callAuth("/request-password-reset", {
      body: { email, redirectTo: "/reset-password" },
    });
    expect(request.status).toBe(200);

    const resetMail = testOutbox.findLast((message) => message.to === email);
    const token = resetMail?.text.match(/reset-password\/([^?\s]+)/)?.[1];
    expect(token).toBeTruthy();

    const reset = await callAuth("/reset-password", {
      body: { token, newPassword: PASSWORD },
    });
    expect(reset.status).toBe(200);

    const activated = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      include: { accounts: true },
    });
    expect(activated.emailVerified).toBe(true);
    expect(activated.accounts.map((account) => account.providerId)).toEqual([
      "credential",
    ]);

    const after = await signIn(email, PASSWORD);
    expect(after.response.status).toBe(200);
  });
});

describe("rate limiting", () => {
  it("returns 429 after too many sign-in attempts from one IP", async () => {
    const ip = nextIp();
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await callAuth("/sign-in/email", {
        ip,
        body: { email: emailFor("nobody"), password: "wrong-password-123" },
      });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 5).every((status) => status === 401)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it("limits app endpoints with the persistent counter", async () => {
    const rule = { name: `test-${runId}`, windowSeconds: 60, max: 2 };

    await consumeRateLimit(rule, "user:a");
    await consumeRateLimit(rule, "user:a");
    await expect(consumeRateLimit(rule, "user:a")).rejects.toBeInstanceOf(
      RateLimitedError,
    );
    await expect(consumeRateLimit(rule, "user:b")).resolves.toBeUndefined();
    await expect(
      consumeRateLimit(rule, "user:a", Date.now() + 61_000),
    ).resolves.toBeUndefined();
  });
});

describe("staff two-factor and admin endpoints", () => {
  let target: { id: string; email: string };
  let clientCookie: string;
  let receptionCookie: string;
  let adminNo2faCookie: string;
  let adminCookie: string;
  let adminSecret: string;
  let admin: { id: string; email: string };

  beforeAll(async () => {
    target = await createVerifiedUser("target", "client");

    const client = await createVerifiedUser("matrix-client", "client");
    clientCookie = (await signIn(client.email)).cookie;

    const reception = await createVerifiedUser("matrix-reception", "reception");
    receptionCookie = (
      await enrollTwoFactor((await signIn(reception.email)).cookie)
    ).cookie;

    const adminWithout2fa = await createVerifiedUser("admin-no-2fa", "admin");
    adminNo2faCookie = (await signIn(adminWithout2fa.email)).cookie;

    admin = await createVerifiedUser("matrix-admin", "admin");
    const enrolled = await enrollTwoFactor((await signIn(admin.email)).cookie);
    adminCookie = enrolled.cookie;
    adminSecret = enrolled.secret;
  });

  it("marks only second-factor sessions as two-factor verified", async () => {
    const withoutSecondFactor = await sessionFor(adminNo2faCookie);
    expect(withoutSecondFactor?.session.twoFactorVerified).toBe(false);

    const verified = await sessionFor(adminCookie);
    expect(verified?.user.twoFactorEnabled).toBe(true);
    expect(verified?.session.twoFactorVerified).toBe(true);
  });

  it("asks for the second factor at the next password sign-in", async () => {
    const first = await callAuth("/sign-in/email", {
      body: { email: admin.email, password: PASSWORD },
    });
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    const pendingCookie = mergeCookies(undefined, first);
    expect(await sessionFor(pendingCookie)).toBeNull();

    const verify = await callAuth("/two-factor/verify-totp", {
      cookie: pendingCookie,
      body: { code: totp(adminSecret) },
    });
    expect(verify.status).toBe(200);
    const session = await sessionFor(mergeCookies(pendingCookie, verify));
    expect(session?.session.twoFactorVerified).toBe(true);
  });

  it.each([
    ["anonymous", () => undefined, 401, "UNAUTHENTICATED"],
    ["client", () => clientCookie, 403, "FORBIDDEN"],
    ["reception", () => receptionCookie, 403, "FORBIDDEN"],
    [
      "admin without two-factor",
      () => adminNo2faCookie,
      403,
      "TWO_FACTOR_REQUIRED",
    ],
  ])(
    "PATCH /admin/users/:id/role denies %s",
    async (_label, cookie, status, code) => {
      const response = await callRoute(changeRoleRoute, "PATCH", target.id, {
        cookie: cookie(),
        body: { role: "reception" },
      });

      expect(response.status).toBe(status);
      expect((await response.json()).error.code).toBe(code);
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { id: target.id } }))
          .role,
      ).toBe("client");
    },
  );

  it.each([
    ["anonymous", () => undefined, 401],
    ["client", () => clientCookie, 403],
    ["reception", () => receptionCookie, 403],
    ["admin without two-factor", () => adminNo2faCookie, 403],
  ])(
    "DELETE /admin/users/:id/two-factor denies %s",
    async (_label, cookie, status) => {
      const response = await callRoute(
        resetTwoFactorRoute,
        "DELETE",
        target.id,
        {
          cookie: cookie(),
        },
      );
      expect(response.status).toBe(status);
    },
  );

  it("rejects cross-origin and invalid requests", async () => {
    const crossOrigin = await callRoute(changeRoleRoute, "PATCH", target.id, {
      cookie: adminCookie,
      body: { role: "reception" },
      origin: "https://evil.test",
    });
    expect(crossOrigin.status).toBe(403);

    const invalid = await callRoute(changeRoleRoute, "PATCH", target.id, {
      cookie: adminCookie,
      body: { role: "superuser" },
    });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("lets an admin change a role, audits it and revokes the target's sessions", async () => {
    const targetCookie = (await signIn(target.email)).cookie;
    expect(await sessionFor(targetCookie)).not.toBeNull();

    const response = await callRoute(changeRoleRoute, "PATCH", target.id, {
      cookie: adminCookie,
      body: { role: "reception" },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: target.id, role: "reception" });
    expect(await sessionFor(targetCookie)).toBeNull();

    const audit = await prisma.auditLog.findFirst({
      where: { action: "user.role_changed", entityId: target.id },
    });
    expect(audit).toMatchObject({
      actorId: admin.id,
      metadata: { from: "client", to: "reception" },
    });

    // The promoted user now needs two-factor before reaching staff endpoints.
    const promoted = await signIn(target.email);
    const denied = await callRoute(changeRoleRoute, "PATCH", admin.id, {
      cookie: promoted.cookie,
      body: { role: "client" },
    });
    expect(denied.status).toBe(403);
  });

  it("does not let an admin change their own role", async () => {
    const response = await callRoute(changeRoleRoute, "PATCH", admin.id, {
      cookie: adminCookie,
      body: { role: "client" },
    });
    expect(response.status).toBe(403);
  });

  it("lets an admin reset a staff member's two-factor, audited", async () => {
    const reception = await createVerifiedUser("reset-2fa", "reception");
    const enrolled = await enrollTwoFactor(
      (await signIn(reception.email)).cookie,
    );

    const response = await callRoute(
      resetTwoFactorRoute,
      "DELETE",
      reception.id,
      {
        cookie: adminCookie,
      },
    );

    expect(response.status).toBe(204);
    expect(await sessionFor(enrolled.cookie)).toBeNull();
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: reception.id } }),
    ).toMatchObject({ twoFactorEnabled: false });
    expect(
      await prisma.twoFactor.findUnique({ where: { userId: reception.id } }),
    ).toBeNull();
    expect(
      await prisma.auditLog.count({
        where: { action: "user.two_factor_reset", entityId: reception.id },
      }),
    ).toBe(1);
  });
});
