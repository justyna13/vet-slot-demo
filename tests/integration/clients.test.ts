/**
 * Client accounts created by reception (plan 7.9) and pets for clients.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { bookAppointment } from "../../server/appointments";
import { auth } from "../../server/auth";
import { createClientByStaff } from "../../server/clients";
import { prisma } from "../../server/db/prisma";
import { testOutbox } from "../../server/email/sender";
import { toApiError } from "../../server/http/errors";
import { createPet } from "../../server/pets";
import {
  RECEPTION,
  at,
  createTestClient,
  errorOf,
  removeAppointmentsOf,
} from "./fixtures";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "walk-in-password-123";
const runId = randomUUID().slice(0, 8);
const NOW = new Date("2030-04-01T08:00:00Z"); // Monday
const createdClientIds: string[] = [];
let ipCounter = 0;

function callAuth(path: string, body: unknown) {
  ipCounter += 1;
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        "x-forwarded-for": `10.77.${ipCounter}.${(Number.parseInt(runId, 16) % 250) + 1}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

const walkIn = (email: string) => ({
  firstName: "Walk",
  lastName: "In",
  email,
  phone: "+48 600 100 200",
  privacyConsent: true as const,
  emailReadBack: true as const,
});

async function created<T extends { id: string }>(promise: Promise<T>) {
  const result = await promise;
  createdClientIds.push(result.id);
  return result;
}

beforeAll(() => {
  vi.stubEnv("SMTP_URL", "");
  testOutbox.length = 0;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await removeAppointmentsOf(createdClientIds);
  await prisma.$disconnect();
});

describe("createClientByStaff (plan 7.9)", () => {
  it("creates a passwordless, unverified client with consent records and audit", async () => {
    const client = await created(
      createClientByStaff(
        walkIn(`  Walk.In-${runId}@Example.TEST `),
        RECEPTION,
        { now: NOW },
      ),
    );

    expect(client).toMatchObject({
      email: `walk.in-${runId}@example.test`,
      firstName: "Walk",
      lastName: "In",
      emailVerified: false,
      createdByStaffId: RECEPTION.userId,
    });
    const stored = await prisma.clientProfile.findUniqueOrThrow({
      where: { id: client.id },
      include: { user: { include: { accounts: true } } },
    });
    expect(stored.user.role).toBe("client");
    expect(stored.user.accounts).toEqual([]);
    expect(stored).toMatchObject({
      createdByStaffId: RECEPTION.userId,
      consentRecordedById: RECEPTION.userId,
      privacyAcceptedAt: NOW,
      marketingConsent: false,
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "client.created_by_staff", entityId: client.id },
      }),
    ).toBe(1);
  });

  it("reports an existing e-mail (any case) with the existing client's id", async () => {
    const email = `dup-${runId}@example.test`;
    const first = await created(createClientByStaff(walkIn(email), RECEPTION));

    expect(
      await errorOf(
        createClientByStaff(walkIn(email.toUpperCase()), RECEPTION),
      ),
    ).toMatchObject({
      status: 409,
      code: "EMAIL_ALREADY_REGISTERED",
      details: { clientId: first.id },
    });
    // Staff accounts are reported without an id.
    const staff = await errorOf(
      createClientByStaff(walkIn("demo-reception@vetslot.local"), RECEPTION),
    );
    expect(staff).toMatchObject({ code: "EMAIL_ALREADY_REGISTERED" });
    expect(staff.details).toBeUndefined();
  });

  it("lets exactly one of two parallel creations with the same e-mail win", async () => {
    const email = `race-${runId}@example.test`;
    const results = await Promise.allSettled([
      createClientByStaff(walkIn(email), RECEPTION),
      createClientByStaff(walkIn(email), RECEPTION),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(1);
    createdClientIds.push(
      (ok[0] as PromiseFulfilledResult<{ id: string }>).value.id,
    );
    expect(
      results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => r.reason.code),
    ).toEqual(["EMAIL_ALREADY_REGISTERED"]);
  });

  it("requires both confirmations, valid data and a staff actor", async () => {
    const email = `invalid-${runId}@example.test`;
    for (const input of [
      { ...walkIn(email), privacyConsent: false },
      { ...walkIn(email), emailReadBack: undefined },
      { ...walkIn("not-an-email") },
      { ...walkIn(email), phone: "call me" },
    ]) {
      const error = await errorOf(
        createClientByStaff(input as never, RECEPTION),
      );
      expect(toApiError(error)).toMatchObject({
        status: 400,
        code: "VALIDATION_ERROR",
      });
    }
    const client = await createTestClient();
    expect(
      await errorOf(createClientByStaff(walkIn(email), client.actor)),
    ).toMatchObject({ status: 403 });
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("walk-in flow: pet and visit by reception, activation by password reset, self-service after", async () => {
    const email = `flow-${runId}@example.test`;
    const client = await created(createClientByStaff(walkIn(email), RECEPTION));
    const pet = await createPet(
      client.id,
      { name: "Burek", species: "dog", sex: "male", birthDate: "2024-05-01" },
      RECEPTION,
    );
    const visit = await bookAppointment(
      {
        petId: pet.id,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-1",
        startsAt: at("2030-04-02", "09:00").toISOString(),
      },
      RECEPTION,
      { now: NOW },
    );
    expect(
      await prisma.reminder.findMany({
        where: { appointmentId: visit.id, kind: "booking_confirmation" },
        select: { toEmail: true },
      }),
    ).toEqual([{ toEmail: email }]);

    // Before activation: no password, so sign-in fails.
    const before = await callAuth("/sign-in/email", {
      email,
      password: PASSWORD,
    });
    expect(before.status).toBe(401);

    const request = await callAuth("/request-password-reset", {
      email,
      redirectTo: "/reset-password",
    });
    expect(request.status).toBe(200);
    const token = testOutbox
      .findLast((message) => message.to === email)
      ?.text.match(/reset-password\/([^?\s]+)/)?.[1];
    expect(token).toBeTruthy();
    expect(
      (await callAuth("/reset-password", { token, newPassword: PASSWORD }))
        .status,
    ).toBe(200);

    const after = await callAuth("/sign-in/email", {
      email,
      password: PASSWORD,
    });
    expect(after.status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.emailVerified).toBe(true);

    // Now the client can book on their own (verified e-mail, complete profile).
    await expect(
      bookAppointment(
        {
          petId: pet.id,
          visitTypeId: "seed-visit-general",
          doctorId: "seed-doctor-1",
          startsAt: at("2030-04-03", "09:00").toISOString(),
        },
        { userId: user.id, role: "client", clientId: client.id },
        { now: NOW },
      ),
    ).resolves.toMatchObject({ status: "confirmed" });
  });
});

describe("createPet", () => {
  it("lets staff add a pet to any active client, with audit", async () => {
    const client = await createTestClient({ pets: 0 });
    const pet = await createPet(
      client.clientId,
      { name: "  Mruczek ", species: "cat", breed: "", notes: "Shy" },
      RECEPTION,
      { now: NOW },
    );
    expect(pet).toMatchObject({
      clientId: client.clientId,
      name: "Mruczek",
      species: "cat",
      breed: null,
      sex: "unknown",
      birthDate: null,
      notes: "Shy",
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "pet.created", entityId: pet.id },
      }),
    ).toBe(1);
  });

  it("lets clients add pets only to their own profile", async () => {
    const owner = await createTestClient({ pets: 0 });
    const stranger = await createTestClient({ pets: 0 });
    await expect(
      createPet(owner.clientId, { name: "Kiwi", species: "bird" }, owner.actor),
    ).resolves.toMatchObject({ clientId: owner.clientId });
    expect(
      await errorOf(
        createPet(
          owner.clientId,
          { name: "Kiwi", species: "bird" },
          stranger.actor,
        ),
      ),
    ).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("rejects anonymised or unknown clients and invalid data", async () => {
    const gone = await createTestClient({ pets: 0 });
    await prisma.clientProfile.update({
      where: { id: gone.clientId },
      data: { anonymizedAt: NOW },
    });
    expect(
      await errorOf(
        createPet(gone.clientId, { name: "X", species: "dog" }, RECEPTION),
      ),
    ).toMatchObject({ status: 404 });
    expect(
      await errorOf(
        createPet("missing", { name: "X", species: "dog" }, RECEPTION),
      ),
    ).toMatchObject({ status: 404 });

    const client = await createTestClient({ pets: 0 });
    expect(
      await errorOf(
        createPet(
          client.clientId,
          { name: "X", species: "dog", birthDate: "2030-04-02" },
          RECEPTION,
          { now: NOW },
        ),
      ),
    ).toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    for (const input of [
      { name: "", species: "dog" },
      { name: "X", species: "dragon" },
      { name: "X", species: "dog", birthDate: "2024-02-30" },
    ]) {
      expect(
        toApiError(
          await errorOf(createPet(client.clientId, input as never, RECEPTION)),
        ),
      ).toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });
});
