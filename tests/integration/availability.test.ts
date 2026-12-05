/**
 * Golden test: availability on a fixed clinic day, using the seeded
 * doctors, rooms, visit types and working hours plus fixture bookings.
 * The date is far from the seed's "now"-relative appointments, and `now`
 * is injected, so the result is deterministic.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppointmentStatus } from "../../generated/prisma/enums";
import { getAvailability } from "../../server/availability";
import { prisma } from "../../server/db/prisma";
import { localTimeToUtc } from "../../server/time/clinic-time";

const ZONE = "Europe/Warsaw";
const DATE = "2030-01-16"; // Wednesday, winter time
const NOW = new Date("2030-01-10T11:00:00Z");
const runId = randomUUID().slice(0, 8);
const id = (name: string) => `golden-${name}-${runId}`;

function at(time: string) {
  const [h, m] = time.split(":").map(Number);
  return new Date(localTimeToUtc(DATE, h * 60 + m, ZONE));
}

function local(iso: string) {
  return new Date(iso).toLocaleTimeString("pl-PL", {
    timeZone: ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Fixture = {
  name: string;
  clientId: string;
  petId: string;
  visitTypeId: string;
  doctorId: string;
  roomId: string;
  from: string;
  to: string;
  bufferMin: number;
  status?: AppointmentStatus;
};

const appointments: Fixture[] = [
  // Dentist busy 09:00-10:10 (incl. buffer) in procedure room 1.
  {
    name: "dental",
    clientId: "seed-profile-2",
    petId: "seed-pet-2",
    visitTypeId: "seed-visit-dental",
    doctorId: "seed-doctor-3",
    roomId: "seed-room-3",
    from: "09:00",
    to: "10:00",
    bufferMin: 10,
  },
  // Another doctor's surgery occupies procedure room 1, 15:00-16:45.
  {
    name: "surgery",
    clientId: "seed-profile-3",
    petId: "seed-pet-5",
    visitTypeId: "seed-visit-surgery",
    doctorId: "seed-doctor-4",
    roomId: "seed-room-3",
    from: "15:00",
    to: "16:30",
    bufferMin: 15,
  },
  // Luna (seed-pet-1) has a check-up 11:40-12:10 with another doctor.
  {
    name: "luna",
    clientId: "seed-profile-1",
    petId: "seed-pet-1",
    visitTypeId: "seed-visit-general",
    doctorId: "seed-doctor-1",
    roomId: "seed-room-1",
    from: "11:40",
    to: "12:10",
    bufferMin: 0,
  },
  // Cancelled visits free the slot.
  {
    name: "cancelled",
    clientId: "seed-profile-3",
    petId: "seed-pet-6",
    visitTypeId: "seed-visit-dental",
    doctorId: "seed-doctor-3",
    roomId: "seed-room-3",
    from: "16:45",
    to: "17:45",
    bufferMin: 10,
    status: AppointmentStatus.cancelled,
  },
];

const dental = (query: Record<string, string> = {}, audience = "client") =>
  getAvailability(
    { visitTypeId: "seed-visit-dental", date: DATE, ...query },
    {
      audience: audience as "client" | "staff",
      clientId: "seed-profile-1",
      now: NOW,
    },
  );

beforeAll(async () => {
  for (const fixture of appointments) {
    const endsAt = at(fixture.to);
    await prisma.appointment.create({
      data: {
        id: id(fixture.name),
        clientId: fixture.clientId,
        petId: fixture.petId,
        visitTypeId: fixture.visitTypeId,
        doctorId: fixture.doctorId,
        roomId: fixture.roomId,
        startsAt: at(fixture.from),
        endsAt,
        occupiedUntil: new Date(endsAt.getTime() + fixture.bufferMin * 60_000),
        status: fixture.status ?? AppointmentStatus.confirmed,
        createdById: "seed-user-reception",
      },
    });
  }
  // Procedure room 2 is blocked all day; the dentist is away 11:00-11:30.
  await prisma.roomBlock.create({
    data: {
      id: id("block"),
      roomId: "seed-room-4",
      startsAt: at("07:00"),
      endsAt: at("19:00"),
      reason: "Golden test",
    },
  });
  await prisma.doctorTimeOff.create({
    data: {
      id: id("off"),
      doctorId: "seed-doctor-3",
      startsAt: at("11:00"),
      endsAt: at("11:30"),
      reason: "Golden test",
    },
  });
});

afterAll(async () => {
  await prisma.appointment.deleteMany({
    where: { id: { in: appointments.map((fixture) => id(fixture.name)) } },
  });
  await prisma.roomBlock.deleteMany({ where: { id: id("block") } });
  await prisma.doctorTimeOff.deleteMany({ where: { id: id("off") } });
  await prisma.$disconnect();
});

describe("availability golden day (dental, 60 min + 10 min buffer)", () => {
  it("returns exactly the expected slots", async () => {
    const slots = await dental();
    expect(slots).toEqual([
      {
        startsAt: at("11:30").toISOString(),
        endsAt: at("12:30").toISOString(),
        doctors: [
          { id: "seed-doctor-3", displayName: "lek. wet. Maria Zielinska" },
        ],
      },
      {
        startsAt: at("11:45").toISOString(),
        endsAt: at("12:45").toISOString(),
        doctors: [
          { id: "seed-doctor-3", displayName: "lek. wet. Maria Zielinska" },
        ],
      },
      {
        startsAt: at("16:45").toISOString(),
        endsAt: at("17:45").toISOString(),
        doctors: [
          { id: "seed-doctor-3", displayName: "lek. wet. Maria Zielinska" },
        ],
      },
    ]);
  });

  it("removes slots that overlap the pet's other visit", async () => {
    const slots = await dental({ petId: "seed-pet-1" });
    expect(slots.map((slot) => local(slot.startsAt))).toEqual(["16:45"]);
  });

  it("ignores the appointment being rescheduled", async () => {
    const slots = await dental({ excludeAppointmentId: id("dental") }, "staff");
    expect(slots.map((slot) => local(slot.startsAt))).toEqual([
      "08:00",
      "08:15",
      "08:30",
      "08:45",
      "09:00",
      "09:15",
      "09:30",
      "09:45",
      "11:30",
      "11:45",
      "16:45",
    ]);
  });

  it("returns nothing for a doctor without the required specialization", async () => {
    expect(await dental({ doctorId: "seed-doctor-1" })).toEqual([]);
  });
});

describe("availability errors", () => {
  it("rejects another client's pet and appointment", async () => {
    await expect(dental({ petId: "seed-pet-2" })).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
    await expect(
      dental({ excludeAppointmentId: id("dental") }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("rejects an unknown or inactive visit type", async () => {
    await expect(
      getAvailability(
        { visitTypeId: "missing", date: DATE },
        { audience: "staff", now: NOW },
      ),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("rejects an impossible calendar date", async () => {
    await expect(dental({ date: "2030-02-30" })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
    });
  });
});
