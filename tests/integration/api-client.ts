/**
 * Calls `/api/v1` Route Handlers like a browser would: real Better Auth
 * sessions (staff with TOTP two-factor), same-origin header, JSON bodies.
 */
import { createHmac, randomUUID } from "node:crypto";
import { expect } from "vitest";

import type { Endpoint } from "../../server/api/endpoint";
import { auth } from "../../server/auth";
import { prisma } from "../../server/db/prisma";

export const ORIGIN = "http://localhost:3000";
export const PASSWORD = "api-test-password-123";
const runId = randomUUID().slice(0, 8);
let ipCounter = 0;

function nextIp() {
  ipCounter += 1;
  return `10.${100 + (ipCounter % 100)}.${Math.floor(ipCounter / 100) % 250}.${(Number.parseInt(runId, 16) % 250) + 1}`;
}

function mergeCookies(previous: string | undefined, response: Response) {
  const jar = new Map<string, string>();
  for (const part of previous?.split("; ").filter(Boolean) ?? []) {
    const [name, ...value] = part.split("=");
    jar.set(name!, value.join("="));
  }
  for (const header of response.headers.getSetCookie()) {
    const [pair, ...attributes] = header.split(";");
    const [name, ...value] = pair!.split("=");
    const expired = attributes.some((a) => /max-age=0/i.test(a.trim()));
    if (expired || value.join("=") === "") jar.delete(name!.trim());
    else jar.set(name!.trim(), value.join("="));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

export function callAuth(path: string, body: unknown, cookie?: string) {
  const headers = new Headers({
    origin: ORIGIN,
    "content-type": "application/json",
    "x-forwarded-for": nextIp(),
  });
  if (cookie) headers.set("cookie", cookie);
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

function totp(secretBase32: string, now = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secretBase32.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const hmac = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

export type ApiUser = {
  userId: string;
  email: string;
  cookie: string;
  /** Client profile id (clients only). */
  clientId?: string;
};

/**
 * Registers a user through Better Auth and signs in. Clients get a verified
 * e-mail and a complete profile; staff enroll TOTP so their session is
 * two-factor verified.
 */
export async function signedInAs(
  role: "client" | "reception" | "admin",
  options: { twoFactor?: boolean } = {},
): Promise<ApiUser> {
  const email = `api-${role}-${randomUUID().slice(0, 8)}@example.test`;
  const signUp = await callAuth("/sign-up/email", {
    name: `API ${role}`,
    email,
    password: PASSWORD,
  });
  expect(signUp.status).toBe(200);
  const user = await prisma.user.update({
    where: { email },
    data: { emailVerified: true, role },
  });

  const signIn = await callAuth("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  expect(signIn.status).toBe(200);
  let cookie = mergeCookies(undefined, signIn);

  if (role === "client") {
    const profile = await prisma.clientProfile.update({
      where: { userId: user.id },
      data: { firstName: "Api", lastName: "Client", phone: "+48500000001" },
    });
    return { userId: user.id, email, cookie, clientId: profile.id };
  }

  if (options.twoFactor ?? true) {
    const enable = await callAuth(
      "/two-factor/enable",
      { password: PASSWORD, method: "totp" },
      cookie,
    );
    expect(enable.status).toBe(200);
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const secret = new URL(totpURI).searchParams.get("secret")!;
    const verify = await callAuth(
      "/two-factor/verify-totp",
      { code: totp(secret) },
      cookie,
    );
    expect(verify.status).toBe(200);
    cookie = mergeCookies(cookie, verify);
  }
  return { userId: user.id, email, cookie };
}

export type CallOptions = {
  as?: ApiUser | null;
  params?: Record<string, string>;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
};

/** Calls an endpoint's handler with a Request built from its definition. */
export async function call(target: Endpoint, options: CallOptions = {}) {
  const { method, path } = target.definition;
  const params = options.params ?? {};
  const url = new URL(
    `/api/v1${path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(params[name] ?? ""))}`,
    ORIGIN,
  );
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const headers = new Headers({
    origin: ORIGIN,
    "x-forwarded-for": nextIp(),
    ...options.headers,
  });
  if (options.as) headers.set("cookie", options.as.cookie);
  if (options.body !== undefined)
    headers.set("content-type", "application/json");

  const response = await target.handle(
    new Request(url, {
      method,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    { params: Promise.resolve(params) },
  );
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: (text ? JSON.parse(text) : undefined) as any, // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}
