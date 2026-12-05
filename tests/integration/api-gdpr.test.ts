/**
 * Data export and account anonymisation (plan 7.8, 9.4). The anonymisation
 * test searches every text and JSON column of the database for the
 * client's original name, phone and e-mail, not a chosen list of fields.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as api from "../../server/api/endpoints/client";
import { prisma } from "../../server/db/prisma";
import {
  PASSWORD,
  call,
  callAuth,
  signedInAs,
  type ApiUser,
} from "./api-client";
import { at, removeAppointmentsOf } from "./fixtures";

const runId = randomUUID().replace(/-/g, "").slice(0, 10);
const cleanupClients: string[] = [];
let reception: ApiUser;

beforeAll(async () => {
  reception = await signedInAs("reception");
});

afterAll(async () => {
  await removeAppointmentsOf(cleanupClients);
  await prisma.$disconnect();
});

/** Inserts a visit directly (far from other tests' dates; no booking rules). */
async function visit(
  owner: ApiUser,
  petId: string,
  day: string,
  time: string,
  status: "confirmed" | "completed",
  doctorId: string,
) {
  const [h] = time.split(":");
  return prisma.appointment.create({
    data: {
      clientId: owner.clientId!,
      petId,
      visitTypeId: "seed-visit-general",
      doctorId,
      roomId: "seed-room-1",
      startsAt: at(day, time),
      endsAt: at(day, `${h}:30`),
      occupiedUntil: at(day, `${h}:30`),
      status,
      createdById: owner.userId,
    },
  });
}

describe("GET /me/data-export", () => {
  it("returns only the caller's data as a file, without staff notes, and audits it", async () => {
    const [anna, bob] = await Promise.all([
      signedInAs("client"),
      signedInAs("client"),
    ]);
    cleanupClients.push(anna.clientId!, bob.clientId!);
    const annaPet = await prisma.pet.create({
      data: { clientId: anna.clientId!, name: `Luna${runId}`, species: "dog" },
    });
    await prisma.pet.create({
      data: { clientId: bob.clientId!, name: `Rex${runId}`, species: "dog" },
    });
    const annaVisit = await visit(
      anna,
      annaPet.id,
      "2031-03-04",
      "09:00",
      "confirmed",
      "seed-doctor-4",
    );
    await prisma.appointment.update({
      where: { id: annaVisit.id },
      data: { staffNote: `Internal note ${runId}` },
    });
    await prisma.vaccination.create({
      data: {
        petId: annaPet.id,
        vaccineName: "Rabies",
        administeredOn: new Date("2026-01-10"),
        nextDueOn: new Date("2027-01-10"),
        createdById: reception.userId,
      },
    });

    const response = await call(api.exportMyData, {
      as: anna,
      // Ignored: the export always uses the session user.
      query: { clientId: bob.clientId },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="vetslot-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(response.body).toMatchObject({
      profile: { id: anna.clientId, email: anna.email },
      pets: [
        {
          id: annaPet.id,
          name: `Luna${runId}`,
          vaccinations: [{ vaccineName: "Rabies", nextDueOn: "2027-01-10" }],
        },
      ],
      appointments: [{ id: annaVisit.id, petName: `Luna${runId}` }],
    });
    const text = JSON.stringify(response.body);
    expect(text).not.toContain(bob.email);
    expect(text).not.toContain(`Rex${runId}`);
    expect(text).not.toContain(bob.clientId!);
    expect(text).not.toContain("Internal note");

    expect(
      await prisma.auditLog.count({
        where: {
          action: "client.data_exported",
          entityId: anna.clientId,
          actorId: anna.userId,
        },
      }),
    ).toBe(1);

    expect((await call(api.exportMyData)).status).toBe(401);
    expect((await call(api.exportMyData, { as: reception })).status).toBe(403);
  });

  it("is rate limited", async () => {
    const carol = await signedInAs("client");
    for (let i = 0; i < 5; i += 1) {
      expect((await call(api.exportMyData, { as: carol })).status).toBe(200);
    }
    expect(await call(api.exportMyData, { as: carol })).toMatchObject({
      status: 429,
      body: { error: { code: "RATE_LIMITED" } },
    });
  });
});

describe("DELETE /me", () => {
  async function columnsContaining(value: string) {
    const columns = await prisma.$queryRaw<
      { table_name: string; column_name: string }[]
    >`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND data_type IN ('text', 'character varying', 'jsonb', 'json')
        AND table_name <> '_prisma_migrations'
    `;
    const hits: string[] = [];
    for (const { table_name, column_name } of columns) {
      const [{ count }] = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
        `SELECT count(*) AS count FROM "${table_name}" WHERE "${column_name}"::text ILIKE $1`,
        `%${value}%`,
      );
      if (Number(count) > 0) hits.push(`${table_name}.${column_name}`);
    }
    return hits;
  }

  it("anonymises the account and leaves no original name, phone or e-mail", async () => {
    const owner = await signedInAs("client");
    cleanupClients.push(owner.clientId!);
    const firstName = `Zuzanna${runId}`;
    const lastName = `Nowak${runId}`;
    const phone = `+48 7${runId.replace(/\D/g, "").padEnd(8, "1").slice(0, 8)}`;
    await prisma.clientProfile.update({
      where: { id: owner.clientId },
      data: { firstName, lastName, phone, marketingConsent: true },
    });
    await prisma.user.update({
      where: { id: owner.userId },
      data: { name: `${firstName} ${lastName}` },
    });
    const pet = await prisma.pet.create({
      data: { clientId: owner.clientId!, name: "Kropka", species: "cat" },
    });
    const past = await visit(
      owner,
      pet.id,
      "2025-04-08",
      "09:00",
      "completed",
      "seed-doctor-4",
    );
    const upcoming = await visit(
      owner,
      pet.id,
      "2031-03-05",
      "10:00",
      "confirmed",
      "seed-doctor-4",
    );
    const vaccination = await prisma.vaccination.create({
      data: {
        petId: pet.id,
        vaccineName: "FVRCP",
        administeredOn: new Date("2026-01-10"),
        nextDueOn: new Date("2031-01-10"),
        createdById: reception.userId,
      },
    });
    await prisma.reminder.createMany({
      data: [
        {
          kind: "booking_confirmation",
          appointmentId: past.id,
          toEmail: owner.email,
          sendAt: at("2025-04-01", "09:00"),
          sentAt: at("2025-04-01", "09:01"),
          status: "sent",
        },
        {
          kind: "appointment_day_before",
          appointmentId: upcoming.id,
          toEmail: owner.email,
          sendAt: at("2031-03-04", "09:00"),
        },
        {
          kind: "vaccination_due",
          vaccinationId: vaccination.id,
          toEmail: owner.email,
          sendAt: at("2031-01-03", "09:00"),
        },
      ],
    });
    await prisma.verification.create({
      data: {
        identifier: `change-email:${owner.email}`,
        value: owner.email,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    for (const value of [owner.email, firstName, lastName, phone]) {
      expect((await columnsContaining(value)).length, value).toBeGreaterThan(0);
    }

    expect(await call(api.deleteMe, { as: reception })).toMatchObject({
      status: 403,
    });
    expect((await call(api.deleteMe, { as: owner })).status).toBe(204);

    // Nothing personal is left anywhere.
    for (const value of [owner.email, firstName, lastName, phone]) {
      expect(await columnsContaining(value), value).toEqual([]);
    }

    // The session is gone and the account cannot sign in again.
    expect((await call(api.getMe, { as: owner })).status).toBe(401);
    const signIn = await callAuth("/sign-in/email", {
      email: owner.email,
      password: PASSWORD,
    });
    expect(signIn.status).not.toBe(200);

    // History stays linked to the anonymised profile.
    const profile = await prisma.clientProfile.findUniqueOrThrow({
      where: { id: owner.clientId },
      include: { user: true, pets: true, appointments: true },
    });
    expect(profile).toMatchObject({
      firstName: "Deleted",
      lastName: "Client",
      phone: null,
      marketingConsent: false,
      anonymizedAt: expect.any(Date),
      user: {
        email: `deleted+${owner.userId}@invalid`,
        name: "Deleted user",
        banned: true,
      },
    });
    expect(profile.pets.map((p) => p.id)).toEqual([pet.id]);
    expect(
      Object.fromEntries(profile.appointments.map((a) => [a.id, a.status])),
    ).toEqual({ [past.id]: "completed", [upcoming.id]: "cancelled" });
    expect(
      await prisma.vaccination.count({ where: { id: vaccination.id } }),
    ).toBe(1);
    expect(
      await prisma.appointmentEvent.count({
        where: { appointmentId: upcoming.id, type: "cancelled" },
      }),
    ).toBe(1);

    const reminders = await prisma.reminder.findMany({
      where: {
        OR: [
          { appointmentId: { in: [past.id, upcoming.id] } },
          { vaccinationId: vaccination.id },
        ],
      },
    });
    expect(reminders).toHaveLength(3);
    expect(reminders.every((r) => r.toEmail === "")).toBe(true);
    expect(reminders.map((r) => r.status).sort()).toEqual([
      "sent",
      "skipped",
      "skipped",
    ]);
    expect(
      await prisma.account.count({ where: { userId: owner.userId } }),
    ).toBe(0);
    expect(
      await prisma.auditLog.count({
        where: { action: "client.anonymized", entityId: owner.clientId },
      }),
    ).toBe(1);
  });
});
