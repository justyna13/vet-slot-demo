/**
 * Client endpoints over HTTP (plan section 8, "Client"): happy paths, error
 * codes and fields. Uses the real clock (bookings are a few days ahead).
 */
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as api from "../../server/api/endpoints/client";
import { prisma } from "../../server/db/prisma";
import { call, signedInAs, type ApiUser } from "./api-client";
import { removeAppointmentsOf } from "./fixtures";

let anna: ApiUser;
let bob: ApiUser;
let reception: ApiUser;

/** A weekday 8-12 days ahead in clinic time (inside the horizon). */
function upcomingWeekday(offsetDays: number): string {
  let day = DateTime.now().setZone("Europe/Warsaw").plus({ days: offsetDays });
  while (day.weekday > 5) day = day.plus({ days: 1 });
  return day.toISODate()!;
}

beforeAll(async () => {
  [anna, bob, reception] = await Promise.all([
    signedInAs("client"),
    signedInAs("client"),
    signedInAs("reception"),
  ]);
});

afterAll(async () => {
  await removeAppointmentsOf([anna.clientId!, bob.clientId!]);
  await prisma.$disconnect();
});

describe("GET/PATCH /me", () => {
  it("returns the own profile and rejects other roles", async () => {
    const me = await call(api.getMe, { as: anna });
    expect(me).toMatchObject({
      status: 200,
      body: {
        id: anna.clientId,
        email: anna.email,
        emailVerified: true,
        profileComplete: true,
      },
    });
    expect((await call(api.getMe)).body.error.code).toBe("UNAUTHENTICATED");
    expect(await call(api.getMe, { as: reception })).toMatchObject({
      status: 403,
      body: { error: { code: "FORBIDDEN" } },
    });
  });

  it("updates allowed fields only", async () => {
    const updated = await call(api.updateMe, {
      as: anna,
      body: { phone: "+48 600 700 800", marketingConsent: true },
    });
    expect(updated.body).toMatchObject({
      phone: "+48 600 700 800",
      marketingConsent: true,
    });
    expect(
      (await call(api.updateMe, { as: anna, body: { phone: "x" } })).status,
    ).toBe(400);
    expect(
      (
        await call(api.updateMe, {
          as: anna,
          body: { email: "evil@example.test" },
        })
      ).status,
    ).toBe(400);
  });
});

describe("pets", () => {
  it("creates, lists, edits and reads the history of own pets only", async () => {
    const created = await call(api.createOwnPet, {
      as: anna,
      body: { name: "Luna", species: "dog", sex: "female" },
    });
    expect(created).toMatchObject({
      status: 201,
      body: { name: "Luna", clientId: anna.clientId, breed: null },
    });
    const petId = created.body.id;

    expect((await call(api.listPets, { as: anna })).body).toEqual([
      created.body,
    ]);
    expect((await call(api.listPets, { as: bob })).body).toEqual([]);
    expect(
      await call(api.getOwnPet, { as: bob, params: { id: petId } }),
    ).toMatchObject({ status: 404, body: { error: { code: "NOT_FOUND" } } });

    const edited = await call(api.updateOwnPet, {
      as: anna,
      params: { id: petId },
      body: { breed: "Labrador", birthDate: "2022-03-01" },
    });
    expect(edited.body).toMatchObject({
      breed: "Labrador",
      birthDate: "2022-03-01",
    });
    expect(
      (
        await call(api.updateOwnPet, {
          as: anna,
          params: { id: petId },
          body: { clientId: bob.clientId },
        })
      ).status,
    ).toBe(400);

    const history = await call(api.getOwnPetHistory, {
      as: anna,
      params: { id: petId },
    });
    expect(history).toMatchObject({
      status: 200,
      body: { pet: { id: petId }, appointments: [], vaccinations: [] },
    });
  });
});

describe("availability and booking", () => {
  let petId: string;
  let otherPetId: string;

  beforeAll(async () => {
    petId = (
      await call(api.createOwnPet, {
        as: anna,
        body: { name: "Milo", species: "cat" },
      })
    ).body.id;
    otherPetId = (
      await call(api.createOwnPet, {
        as: anna,
        body: { name: "Figa", species: "rabbit" },
      })
    ).body.id;
  });

  async function slots(date: string) {
    const response = await call(api.getClientAvailability, {
      as: anna,
      query: { visitTypeId: "seed-visit-general", date, petId },
    });
    expect(response.status).toBe(200);
    return response.body as { startsAt: string; doctors: { id: string }[] }[];
  }

  it("books a free slot, rejects a taken one and lists own visits without staff fields", async () => {
    const date = upcomingWeekday(8);
    const [first] = await slots(date);
    expect(first).toBeDefined();

    const booked = await call(api.bookOwnAppointment, {
      as: anna,
      body: {
        petId,
        visitTypeId: "seed-visit-general",
        doctorId: first.doctors[0].id,
        startsAt: first.startsAt,
        reason: "Annual check-up",
      },
    });
    expect(booked).toMatchObject({
      status: 201,
      body: { status: "confirmed", petId, startsAt: first.startsAt },
    });
    expect(booked.body).not.toHaveProperty("staffNote");

    const again = await call(api.bookOwnAppointment, {
      as: anna,
      body: {
        petId: otherPetId,
        visitTypeId: "seed-visit-general",
        doctorId: first.doctors[0].id,
        startsAt: first.startsAt,
      },
    });
    expect(again).toMatchObject({
      status: 409,
      body: { error: { code: "SLOT_TAKEN" } },
    });

    await prisma.appointment.update({
      where: { id: booked.body.id },
      data: { staffNote: "Internal: aggressive when vaccinated" },
    });
    const mine = await call(api.listMyAppointments, {
      as: anna,
      query: { pageSize: 10 },
    });
    expect(mine.body.total).toBe(1);
    expect(mine.body.items[0]).toMatchObject({
      id: booked.body.id,
      petName: "Milo",
      visitTypeCode: "general_checkup",
    });
    expect(mine.body.items[0]).not.toHaveProperty("staffNote");

    const one = await call(api.getOwnAppointment, {
      as: anna,
      params: { id: booked.body.id },
    });
    expect(one.status).toBe(200);
    expect(one.body).not.toHaveProperty("staffNote");
    expect(
      await call(api.getOwnAppointment, {
        as: bob,
        params: { id: booked.body.id },
      }),
    ).toMatchObject({ status: 404 });

    const history = await call(api.getOwnPetHistory, {
      as: anna,
      params: { id: petId },
    });
    expect(history.body.appointments).toHaveLength(1);
    expect(history.body.appointments[0]).not.toHaveProperty("staffNote");

    // The pet cannot be deleted while it has an upcoming visit.
    expect(
      await call(api.deleteOwnPet, { as: anna, params: { id: petId } }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: "CONFLICTS_PRESENT" } },
    });
  });

  it("reschedules and cancels an own visit", async () => {
    const date = upcomingWeekday(10);
    const available = await slots(date);
    const [from, to] = [available[0], available.at(-1)!];
    const booked = await call(api.bookOwnAppointment, {
      as: anna,
      body: {
        petId,
        visitTypeId: "seed-visit-general",
        doctorId: from.doctors[0].id,
        startsAt: from.startsAt,
      },
    });
    expect(booked.status).toBe(201);

    const moved = await call(api.rescheduleOwnAppointment, {
      as: anna,
      params: { id: booked.body.id },
      body: { startsAt: to.startsAt, doctorId: to.doctors[0].id, version: 1 },
    });
    expect(moved).toMatchObject({
      status: 200,
      body: { startsAt: to.startsAt, version: 2 },
    });

    expect(
      await call(api.cancelOwnAppointment, {
        as: bob,
        params: { id: booked.body.id },
        body: {},
      }),
    ).toMatchObject({ status: 404 });
    const cancelled = await call(api.cancelOwnAppointment, {
      as: anna,
      params: { id: booked.body.id },
      body: { version: 2 },
    });
    expect(cancelled).toMatchObject({
      status: 200,
      body: { status: "cancelled", version: 3 },
    });
    expect(
      await call(api.cancelOwnAppointment, {
        as: anna,
        params: { id: booked.body.id },
        body: {},
      }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: "INVALID_TRANSITION" } },
    });
  });

  it("validates the query and the date", async () => {
    expect(
      await call(api.getClientAvailability, {
        as: anna,
        query: { visitTypeId: "seed-visit-general", date: "tomorrow" },
      }),
    ).toMatchObject({
      status: 400,
      body: { error: { code: "VALIDATION_ERROR" } },
    });
    expect(
      await call(api.getClientAvailability, {
        as: anna,
        query: {
          visitTypeId: "seed-visit-general",
          date: upcomingWeekday(8),
          petId: "nope",
        },
      }),
    ).toMatchObject({ status: 404 });
  });

  it("forbids self-service booking with an unverified e-mail", async () => {
    const unverified = await signedInAs("client");
    await prisma.user.update({
      where: { id: unverified.userId },
      data: { emailVerified: false },
    });
    const pet = await call(api.createOwnPet, {
      as: unverified,
      body: { name: "Kiwi", species: "bird" },
    });
    const date = upcomingWeekday(9);
    const [slot] = await slots(date);
    expect(
      await call(api.bookOwnAppointment, {
        as: unverified,
        body: {
          petId: pet.body.id,
          visitTypeId: "seed-visit-general",
          doctorId: slot.doctors[0].id,
          startsAt: slot.startsAt,
        },
      }),
    ).toMatchObject({
      status: 403,
      body: {
        error: { code: "FORBIDDEN", details: { reason: "EMAIL_NOT_VERIFIED" } },
      },
    });
  });
});
