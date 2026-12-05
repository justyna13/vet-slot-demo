/**
 * Staff endpoints over HTTP (plan section 8, "Staff"). Visits are booked
 * ~40 days ahead: inside the horizon, beyond the seed's appointments.
 */
import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as api from "../../server/api/endpoints/staff";
import { prisma } from "../../server/db/prisma";
import { call, signedInAs, type ApiUser } from "./api-client";
import { at, removeAppointmentsOf } from "./fixtures";

let reception: ApiUser;
let admin: ApiUser;
let clientUser: ApiUser;
const runId = randomUUID().slice(0, 8);
const createdClients: string[] = [];

function weekdayAhead(offsetDays: number): string {
  let day = DateTime.now().setZone("Europe/Warsaw").plus({ days: offsetDays });
  while (day.weekday > 5) day = day.plus({ days: 1 });
  return day.toISODate()!;
}
const DAY = weekdayAhead(40);

beforeAll(async () => {
  [reception, admin, clientUser] = await Promise.all([
    signedInAs("reception"),
    signedInAs("admin"),
    signedInAs("client"),
  ]);
});

afterAll(async () => {
  await removeAppointmentsOf(createdClients);
  await prisma.$disconnect();
});

const walkIn = (email: string) => ({
  firstName: "Zofia",
  lastName: `Walkin${runId}`,
  email,
  phone: "+48 600 111 222",
  privacyConsent: true,
  emailReadBack: true,
});

async function newClientWithPet() {
  const email = `walkin-${randomUUID().slice(0, 8)}@example.test`;
  const client = await call(api.createStaffClient, {
    as: reception,
    body: walkIn(email),
  });
  expect(client.status).toBe(201);
  createdClients.push(client.body.id);
  const pet = await call(api.createStaffClientPet, {
    as: reception,
    params: { id: client.body.id },
    body: { name: "Burek", species: "dog" },
  });
  expect(pet.status).toBe(201);
  return {
    clientId: client.body.id as string,
    petId: pet.body.id as string,
    email,
  };
}

describe("access", () => {
  it("requires a staff role with a two-factor session", async () => {
    const noTwoFactor = await signedInAs("reception", { twoFactor: false });
    const query = {
      from: at(DAY, "00:00").toISOString(),
      to: at(DAY, "23:59").toISOString(),
    };
    expect(
      (await call(api.getStaffCalendar, { as: noTwoFactor, query })).body.error
        .code,
    ).toBe("TWO_FACTOR_REQUIRED");
    expect(
      (await call(api.getStaffCalendar, { as: clientUser, query })).body.error
        .code,
    ).toBe("FORBIDDEN");
    expect((await call(api.getStaffCalendar, { query })).status).toBe(401);
    expect(
      (await call(api.getStaffCalendar, { as: admin, query })).status,
    ).toBe(200);
  });
});

describe("clients", () => {
  it("creates a walk-in client, finds it, shows the card and audits the read", async () => {
    const { clientId, email } = await newClientWithPet();

    const duplicate = await call(api.createStaffClient, {
      as: reception,
      body: walkIn(email.toUpperCase()),
    });
    expect(duplicate).toMatchObject({
      status: 409,
      body: {
        error: { code: "EMAIL_ALREADY_REGISTERED", details: { clientId } },
      },
    });
    expect(
      (
        await call(api.createStaffClient, {
          as: reception,
          body: { ...walkIn(email), privacyConsent: false },
        })
      ).status,
    ).toBe(400);

    const found = await call(api.searchStaffClients, {
      as: reception,
      query: { search: email.split("@")[0] },
    });
    expect(found.body).toEqual({
      total: 1,
      items: [
        expect.objectContaining({
          id: clientId,
          activated: false,
          petCount: 1,
        }),
      ],
    });

    const card = await call(api.getStaffClient, {
      as: reception,
      params: { id: clientId },
    });
    expect(card).toMatchObject({
      status: 200,
      body: {
        id: clientId,
        email,
        activated: false,
        pets: [{ name: "Burek" }],
      },
    });
    expect(
      await prisma.auditLog.count({
        where: {
          action: "client.read",
          entityId: clientId,
          actorId: reception.userId,
        },
      }),
    ).toBe(1);
    expect(
      (
        await call(api.getStaffClient, {
          as: reception,
          params: { id: "missing" },
        })
      ).status,
    ).toBe(404);
  });
});

describe("appointments", () => {
  it("books, notes, moves rooms, guards versions and transitions, cancels", async () => {
    const { petId } = await newClientWithPet();
    const slots = await call(api.getStaffAvailability, {
      as: reception,
      query: { visitTypeId: "seed-visit-general", date: DAY, petId },
    });
    expect(slots.status).toBe(200);
    const slot = slots.body.find(
      (s: { startsAt: string }) =>
        s.startsAt === at(DAY, "08:00").toISOString(),
    );
    expect(slot).toBeDefined();

    const booked = await call(api.bookStaffAppointment, {
      as: reception,
      body: {
        petId,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-1",
        startsAt: slot.startsAt,
      },
    });
    expect(booked).toMatchObject({
      status: 201,
      body: { roomId: "seed-room-1", staffNote: null, version: 1 },
    });
    const id = booked.body.id as string;
    const patch = (body: object) =>
      call(api.patchStaffAppointment, { as: reception, params: { id }, body });

    expect(
      await patch({ version: 1, staffNote: "Bring vaccination book" }),
    ).toMatchObject({
      status: 200,
      body: { staffNote: "Bring vaccination book", version: 2 },
    });
    expect(await patch({ version: 1, staffNote: "stale" })).toMatchObject({
      status: 409,
      body: { error: { code: "VERSION_CONFLICT" } },
    });
    expect(
      await patch({ version: 2, staffNote: "x", status: "completed" }),
    ).toMatchObject({
      status: 400,
    });
    expect(await patch({ version: 2, roomId: "seed-room-2" })).toMatchObject({
      status: 200,
      body: { roomId: "seed-room-2", startsAt: slot.startsAt, version: 3 },
    });
    expect(await patch({ version: 3, status: "completed" })).toMatchObject({
      status: 409,
      body: { error: { code: "INVALID_TRANSITION" } },
    });

    const events = await prisma.appointmentEvent.findMany({
      where: { appointmentId: id },
      orderBy: { createdAt: "asc" },
    });
    expect(events.map((e) => e.type)).toEqual([
      "created",
      "note_updated",
      "rescheduled",
    ]);

    const cancel = (body: object) =>
      call(api.cancelStaffAppointment, { as: reception, params: { id }, body });
    expect((await cancel({})).status).toBe(400);
    expect(await cancel({ reason: "Owner called", version: 3 })).toMatchObject({
      status: 200,
      body: { status: "cancelled", cancellationReason: "Owner called" },
    });
  });

  it("lists conflicts for an urgent visit", async () => {
    const regular = await newClientWithPet();
    const urgent = await newClientWithPet();
    const booked = await call(api.bookStaffAppointment, {
      as: reception,
      body: {
        petId: regular.petId,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-2",
        startsAt: at(DAY, "10:00").toISOString(),
      },
    });
    expect(booked.status).toBe(201);

    const response = await call(api.createStaffUrgentAppointment, {
      as: reception,
      body: {
        petId: urgent.petId,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-2",
        startsAt: at(DAY, "10:10").toISOString(),
      },
    });
    expect(response).toMatchObject({
      status: 409,
      body: {
        error: {
          code: "CONFLICTS_PRESENT",
          details: { conflicts: [{ id: booked.body.id, kind: "doctor" }] },
        },
      },
    });
  });
});

describe("pets and vaccinations", () => {
  it("records a vaccination with its reminder and shows the pet history (audited)", async () => {
    const { petId } = await newClientWithPet();
    const nextDue = DateTime.now().plus({ days: 100 }).toISODate()!;
    const vaccination = await call(api.createStaffVaccination, {
      as: reception,
      body: {
        petId,
        vaccineName: "Rabies",
        administeredOn: DateTime.now().toISODate(),
        nextDueOn: nextDue,
      },
    });
    expect(vaccination).toMatchObject({
      status: 201,
      body: { petId, vaccineName: "Rabies", nextDueOn: nextDue },
    });
    expect(
      await prisma.reminder.count({
        where: {
          vaccinationId: vaccination.body.id,
          kind: "vaccination_due",
          status: "pending",
        },
      }),
    ).toBe(1);
    expect(
      (
        await call(api.createStaffVaccination, {
          as: reception,
          body: {
            petId,
            vaccineName: "X",
            administeredOn: "2026-05-01",
            nextDueOn: "2026-04-01",
          },
        })
      ).status,
    ).toBe(400);

    const edited = await call(api.updateStaffPet, {
      as: reception,
      params: { id: petId },
      body: { notes: "Bites when nervous" },
    });
    expect(edited.body.notes).toBe("Bites when nervous");

    const history = await call(api.getStaffPet, {
      as: reception,
      params: { id: petId },
    });
    expect(history).toMatchObject({
      status: 200,
      body: { pet: { id: petId }, vaccinations: [{ vaccineName: "Rabies" }] },
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "pet.read", entityId: petId },
      }),
    ).toBe(1);

    await prisma.reminder.deleteMany({
      where: { vaccinationId: vaccination.body.id },
    });
  });
});

describe("calendar", () => {
  it("groups the day's visits by doctor or room and limits the range", async () => {
    const { petId } = await newClientWithPet();
    const booked = await call(api.bookStaffAppointment, {
      as: reception,
      body: {
        petId,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-1",
        startsAt: at(DAY, "14:00").toISOString(),
      },
    });
    const query = {
      from: at(DAY, "00:00").toISOString(),
      to: at(DAY, "23:59").toISOString(),
    };

    const byDoctor = await call(api.getStaffCalendar, { as: reception, query });
    const doctorGroup = byDoctor.body.groups.find(
      (g: { id: string }) => g.id === "seed-doctor-1",
    );
    expect(doctorGroup.appointments).toContainEqual(
      expect.objectContaining({
        id: booked.body.id,
        petName: "Burek",
        clientName: `Zofia Walkin${runId}`,
        roomName: "Gabinet 1",
      }),
    );

    const byRoom = await call(api.getStaffCalendar, {
      as: reception,
      query: { ...query, groupBy: "room" },
    });
    expect(byRoom.body.groupBy).toBe("room");
    expect(byRoom.body.groups.map((g: { id: string }) => g.id)).toContain(
      "seed-room-5",
    );

    expect(
      (
        await call(api.getStaffCalendar, {
          as: reception,
          query: {
            from: query.from,
            to: at(weekdayAhead(80), "00:00").toISOString(),
          },
        })
      ).status,
    ).toBe(400);
  });
});
