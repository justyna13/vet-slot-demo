/**
 * Concurrency (plan section 13): parallel bookings race for the same
 * resources; the database constraints must let exactly one win.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bookAppointment, type Actor } from "../../server/appointments";
import { prisma } from "../../server/db/prisma";
import {
  RECEPTION,
  at,
  createTestClient,
  removeAppointmentsOf,
  type TestClient,
} from "./fixtures";

const NOW = new Date("2030-03-01T09:00:00Z"); // Friday
const GENERAL = "seed-visit-general";
const blockId = `concurrency-block-${randomUUID().slice(0, 8)}`;
const clients: TestClient[] = [];

let many: TestClient;

beforeAll(async () => {
  many = await createTestClient({ pets: 20 });
  clients.push(many);
});

afterAll(async () => {
  await removeAppointmentsOf(clients.map((c) => c.clientId));
  await prisma.roomBlock.deleteMany({ where: { id: { startsWith: blockId } } });
  await prisma.$disconnect();
});

type Attempt = {
  petId: string;
  doctorId: string;
  actor?: Actor;
  time?: string;
};

/** Fires all attempts at once and summarises the outcomes. */
async function race(date: string, time: string, attempts: Attempt[]) {
  const results = await Promise.allSettled(
    attempts.map((attempt) =>
      bookAppointment(
        {
          petId: attempt.petId,
          visitTypeId: GENERAL,
          doctorId: attempt.doctorId,
          startsAt: at(date, attempt.time ?? time).toISOString(),
        },
        attempt.actor ?? RECEPTION,
        { now: NOW },
      ),
    ),
  );
  const codes = results
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => (r.reason as { code?: string }).code ?? String(r.reason));
  return {
    successes: results.filter((r) => r.status === "fulfilled").length,
    codes,
  };
}

describe("parallel bookings", () => {
  it("20 bookings of one doctor's slot: exactly one succeeds", async () => {
    const outcome = await race(
      "2030-03-04",
      "09:00",
      many.petIds.map((petId) => ({ petId, doctorId: "seed-doctor-1" })),
    );
    expect(outcome.successes).toBe(1);
    expect(outcome.codes).toEqual(Array(19).fill("SLOT_TAKEN"));
    expect(
      await prisma.appointment.count({
        where: {
          doctorId: "seed-doctor-1",
          startsAt: at("2030-03-04", "09:00"),
          status: "confirmed",
        },
      }),
    ).toBe(1);
  });

  it("two clients' pets, same doctor and time: one wins", async () => {
    const a = await createTestClient();
    const b = await createTestClient();
    clients.push(a, b);
    const outcome = await race("2030-03-04", "10:00", [
      { petId: a.petIds[0], doctorId: "seed-doctor-2", actor: a.actor },
      { petId: b.petIds[0], doctorId: "seed-doctor-2", actor: b.actor },
    ]);
    expect(outcome).toEqual({ successes: 1, codes: ["SLOT_TAKEN"] });
  });

  it("different doctors competing for the last free room: one wins", async () => {
    // Consultation room 2 is blocked all day, so only room 1 is left.
    await prisma.roomBlock.create({
      data: {
        id: blockId,
        roomId: "seed-room-2",
        startsAt: at("2030-03-05", "07:00"),
        endsAt: at("2030-03-05", "19:00"),
        reason: "Concurrency test",
      },
    });
    for (const [i, time] of ["08:00", "09:00", "10:00", "11:00"].entries()) {
      const outcome = await race("2030-03-05", time, [
        { petId: many.petIds[2 * i], doctorId: "seed-doctor-1" },
        { petId: many.petIds[2 * i + 1], doctorId: "seed-doctor-2" },
      ]);
      expect(outcome).toEqual({ successes: 1, codes: ["SLOT_TAKEN"] });
    }
  });

  it("one pet with two doctors at once: one wins, the other is PET_BUSY", async () => {
    const outcome = await race("2030-03-06", "09:00", [
      { petId: many.petIds[0], doctorId: "seed-doctor-1" },
      { petId: many.petIds[0], doctorId: "seed-doctor-2" },
    ]);
    expect(outcome).toEqual({ successes: 1, codes: ["PET_BUSY"] });
  });

  it("parallel bookings cannot exceed a client's active-visit limit", async () => {
    const limited = await createTestClient({ pets: 1 });
    clients.push(limited);
    const self = {
      petId: limited.petIds[0],
      doctorId: "seed-doctor-1",
      actor: limited.actor,
    };
    for (const time of ["08:00", "08:30", "09:00", "09:30"]) {
      await race("2030-03-07", time, [self]);
    }
    // 4 active visits, limit 5: five parallel requests at different times.
    const outcome = await race(
      "2030-03-07",
      "00:00",
      ["10:00", "10:30", "11:00", "11:30", "13:00"].map((time) => ({
        ...self,
        time,
      })),
    );
    expect(outcome.successes).toBe(1);
    expect(outcome.codes).toEqual(Array(4).fill("BOOKING_LIMIT_REACHED"));
  });
});
