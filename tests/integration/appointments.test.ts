import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  bookAppointment,
  cancelAppointment,
  changeAppointmentStatus,
  createUrgentAppointment,
  rescheduleAppointment,
} from "../../server/appointments";
import {
  TRANSACTION_OPTIONS,
  writeWithRoomFallback,
} from "../../server/appointments/store";
import { prisma } from "../../server/db/prisma";
import {
  RECEPTION,
  at,
  createTestClient,
  errorOf,
  removeAppointmentsOf,
  type TestClient,
} from "./fixtures";

// Friday 1 February 2030, 10:00 in Warsaw. Visits below are Feb/early Mar.
const NOW = new Date("2030-02-01T09:00:00Z");
const opts = { now: NOW };
const GENERAL = "seed-visit-general"; // 30 min, consultation, general
const D1 = "seed-doctor-1";
const D2 = "seed-doctor-2";

const clients: TestClient[] = [];
async function client(options?: Parameters<typeof createTestClient>[0]) {
  const created = await createTestClient(options);
  clients.push(created);
  return created;
}

let anna: TestClient;
let other: TestClient;

beforeAll(async () => {
  anna = await client({ pets: 3 });
  other = await client({ pets: 2 });
});

afterAll(async () => {
  await removeAppointmentsOf(clients.map((c) => c.clientId));
  await prisma.$disconnect();
});

const book = (
  who: TestClient | "staff",
  petId: string,
  date: string,
  time: string,
  doctorId = D1,
  visitTypeId = GENERAL,
) =>
  bookAppointment(
    { petId, visitTypeId, doctorId, startsAt: at(date, time).toISOString() },
    who === "staff" ? RECEPTION : who.actor,
    opts,
  );

describe("booking (plan 7.3)", () => {
  it("books a confirmed visit with event, reminders and audit in one go", async () => {
    const visit = await book(anna, anna.petIds[0], "2030-02-04", "09:00");

    expect(visit).toMatchObject({
      status: "confirmed",
      clientId: anna.clientId,
      doctorId: D1,
      roomId: "seed-room-1",
      startsAt: at("2030-02-04", "09:00").toISOString(),
      endsAt: at("2030-02-04", "09:30").toISOString(),
      version: 1,
      isUrgent: false,
    });
    expect(visit).not.toHaveProperty("staffNote");

    const stored = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: true, reminders: true },
    });
    expect(stored.occupiedUntil).toEqual(at("2030-02-04", "09:30"));
    expect(stored.createdById).toBe(anna.userId);
    expect(stored.events.map((e) => e.type)).toEqual(["created"]);
    expect(
      stored.reminders
        .map((r) => [r.kind, r.status, r.sendAt.toISOString(), r.toEmail])
        .sort(),
    ).toEqual([
      [
        "appointment_day_before",
        "pending",
        at("2030-02-03", "18:00").toISOString(),
        anna.email,
      ],
      ["booking_confirmation", "pending", NOW.toISOString(), anna.email],
    ]);
    expect(
      await prisma.auditLog.count({
        where: { action: "appointment.created", entityId: visit.id },
      }),
    ).toBe(1);
  });

  it("rejects a taken doctor, a busy pet and off-grid or too-early starts", async () => {
    // anna.petIds[0] is booked with D1 at 2030-02-04 09:00 (previous test).
    expect(
      await errorOf(book(anna, anna.petIds[1], "2030-02-04", "09:00")),
    ).toMatchObject({ status: 409, code: "SLOT_TAKEN" });
    expect(
      await errorOf(book(anna, anna.petIds[0], "2030-02-04", "09:15", D2)),
    ).toMatchObject({ status: 409, code: "PET_BUSY" });
    expect(
      await errorOf(book(anna, anna.petIds[1], "2030-02-04", "09:05")),
    ).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      details: { reason: "OFF_GRID" },
    });
    expect(
      await errorOf(book(anna, anna.petIds[1], "2030-02-01", "11:00")),
    ).toMatchObject({
      status: 400,
      details: { reason: "OUTSIDE_WINDOW" },
    });
  });

  it("lets staff book closer to now than clients", async () => {
    const visit = await book("staff", anna.petIds[1], "2030-02-01", "11:00");
    expect(visit.status).toBe("confirmed");
    expect(visit).toHaveProperty("staffNote", null);
  });

  it("rejects another client's pet as not found", async () => {
    expect(
      await errorOf(book(anna, other.petIds[0], "2030-02-04", "10:00")),
    ).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("requires a verified e-mail and a complete profile for self-service only", async () => {
    const unverified = await client({ emailVerified: false });
    expect(
      await errorOf(
        book(unverified, unverified.petIds[0], "2030-02-04", "10:00"),
      ),
    ).toMatchObject({
      status: 403,
      code: "FORBIDDEN",
      details: { reason: "EMAIL_NOT_VERIFIED" },
    });

    const incomplete = await client({ phone: null });
    expect(
      await errorOf(
        book(incomplete, incomplete.petIds[0], "2030-02-04", "10:00"),
      ),
    ).toMatchObject({ status: 403, details: { reason: "PROFILE_INCOMPLETE" } });

    // Reception may book for both (e.g. a staff-created, not yet activated account).
    await expect(
      book("staff", unverified.petIds[0], "2030-02-04", "10:00"),
    ).resolves.toMatchObject({ status: "confirmed" });
    await expect(
      book("staff", incomplete.petIds[0], "2030-02-04", "10:00", D2),
    ).resolves.toMatchObject({ status: "confirmed" });
  });

  it("enforces the active-visit limit for clients but not for staff", async () => {
    const busy = await client({ pets: 1 });
    for (const time of ["08:00", "09:00", "10:00", "11:00", "14:00"]) {
      await book(busy, busy.petIds[0], "2030-02-05", time);
    }
    expect(
      await errorOf(book(busy, busy.petIds[0], "2030-02-05", "15:00")),
    ).toMatchObject({ status: 409, code: "BOOKING_LIMIT_REACHED" });
    await expect(
      book("staff", busy.petIds[0], "2030-02-05", "15:00"),
    ).resolves.toMatchObject({ status: "confirmed" });
  });
});

describe("room fallback (plan 7.3 step 3)", () => {
  it("tries the next room on a room conflict and stops on a doctor conflict", async () => {
    // D2 occupies room 1 at 10:00; D1 then asks for room 1 first.
    await book("staff", other.petIds[0], "2030-02-06", "10:00", D2);
    const startsAt = at("2030-02-06", "10:00");
    const endsAt = at("2030-02-06", "10:30");
    const data = {
      clientId: anna.clientId,
      petId: anna.petIds[2],
      visitTypeId: GENERAL,
      doctorId: D1,
      startsAt,
      endsAt,
      occupiedUntil: endsAt,
      createdById: RECEPTION.userId,
    };

    const created = await prisma.$transaction(
      (tx) =>
        writeWithRoomFallback(tx, ["seed-room-1", "seed-room-2"], (roomId) =>
          tx.appointment.create({ data: { ...data, roomId } }),
        ),
      TRANSACTION_OPTIONS,
    );
    expect(created.roomId).toBe("seed-room-2");

    expect(
      await errorOf(
        prisma.$transaction(
          (tx) =>
            writeWithRoomFallback(
              tx,
              ["seed-room-1", "seed-room-2"],
              (roomId) =>
                tx.appointment.create({
                  data: { ...data, petId: anna.petIds[1], roomId },
                }),
            ),
          TRANSACTION_OPTIONS,
        ),
      ),
    ).toMatchObject({ status: 409, code: "SLOT_TAKEN" });
  });
});

describe("status transitions (plan 7.4)", () => {
  it("completes a visit only from its start, with optimistic locking", async () => {
    const visit = await book("staff", other.petIds[1], "2030-02-07", "09:00");
    const start = at("2030-02-07", "09:00");
    const change = (input: object, now: Date, actor = RECEPTION) =>
      changeAppointmentStatus(visit.id, input as never, actor, { now });

    expect(
      await errorOf(
        change(
          { status: "completed", version: 1 },
          new Date(start.getTime() - 1),
        ),
      ),
    ).toMatchObject({
      code: "INVALID_TRANSITION",
      details: { reason: "NOT_STARTED" },
    });
    expect(
      await errorOf(
        change({ status: "completed", version: 1 }, start, anna.actor),
      ),
    ).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(
      await errorOf(change({ status: "completed", version: 7 }, start)),
    ).toMatchObject({ status: 409, code: "VERSION_CONFLICT" });

    const done = await change({ status: "completed", version: 1 }, start);
    expect(done).toMatchObject({ status: "completed", version: 2 });

    expect(
      await errorOf(change({ status: "no_show", version: 2 }, start)),
    ).toMatchObject({
      code: "INVALID_TRANSITION",
      details: { reason: "TERMINAL_STATUS" },
    });

    const stored = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: { orderBy: { createdAt: "asc" } }, reminders: true },
    });
    expect(stored.events.map((e) => e.type)).toEqual([
      "created",
      "status_changed",
    ]);
    expect(stored.reminders.every((r) => r.status !== "pending")).toBe(true);
  });

  it("marks a no-show only after the start", async () => {
    const visit = await book("staff", other.petIds[1], "2030-02-07", "10:00");
    const start = at("2030-02-07", "10:00");
    expect(
      await errorOf(
        changeAppointmentStatus(
          visit.id,
          { status: "no_show", version: 1 },
          RECEPTION,
          {
            now: start,
          },
        ),
      ),
    ).toMatchObject({ code: "INVALID_TRANSITION" });
    await expect(
      changeAppointmentStatus(
        visit.id,
        { status: "no_show", version: 1 },
        RECEPTION,
        {
          now: new Date(start.getTime() + 60_000),
        },
      ),
    ).resolves.toMatchObject({ status: "no_show", version: 2 });
  });
});

describe("cancellation (plan 7.5)", () => {
  it("lets a client cancel early enough and frees the slot", async () => {
    const visit = await book(anna, anna.petIds[0], "2030-02-08", "09:00");
    const cancelled = await cancelAppointment(visit.id, {}, anna.actor, opts);
    expect(cancelled).toMatchObject({
      status: "cancelled",
      version: 2,
      cancelledAt: NOW.toISOString(),
    });

    const stored = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: true, reminders: true },
    });
    expect(stored.cancelledById).toBe(anna.userId);
    expect(stored.events.map((e) => e.type).sort()).toEqual([
      "cancelled",
      "created",
    ]);
    expect(
      Object.fromEntries(stored.reminders.map((r) => [r.kind, r.status])),
    ).toEqual({
      booking_confirmation: "skipped",
      appointment_day_before: "skipped",
      cancellation: "pending",
    });

    await expect(
      book(other, other.petIds[0], "2030-02-08", "09:00"),
    ).resolves.toMatchObject({ status: "confirmed" });
    expect(
      await errorOf(cancelAppointment(visit.id, {}, anna.actor, opts)),
    ).toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("blocks clients inside the window but not staff (with a reason)", async () => {
    const visit = await book(anna, anna.petIds[0], "2030-02-08", "10:00");
    const late = {
      now: new Date(at("2030-02-08", "10:00").getTime() - 23 * 3_600_000),
    };

    expect(
      await errorOf(cancelAppointment(visit.id, {}, anna.actor, late)),
    ).toMatchObject({ status: 409, code: "CANCELLATION_WINDOW_PASSED" });
    expect(
      await errorOf(cancelAppointment(visit.id, {}, RECEPTION, late)),
    ).toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    expect(
      await errorOf(cancelAppointment(visit.id, {}, other.actor, opts)),
    ).toMatchObject({ status: 404, code: "NOT_FOUND" });
    expect(
      await errorOf(
        cancelAppointment(
          visit.id,
          { reason: "Doctor ill", version: 9 },
          RECEPTION,
          late,
        ),
      ),
    ).toMatchObject({ code: "VERSION_CONFLICT" });

    await expect(
      cancelAppointment(visit.id, { reason: "Doctor ill" }, RECEPTION, late),
    ).resolves.toMatchObject({
      status: "cancelled",
      cancellationReason: "Doctor ill",
    });
  });
});

describe("reschedule (plan 7.5, D-1 in place)", () => {
  it("moves the same row, re-arms reminders and keeps history", async () => {
    const visit = await book(anna, anna.petIds[0], "2030-02-11", "09:00");
    const moved = await rescheduleAppointment(
      visit.id,
      { startsAt: at("2030-02-12", "09:00").toISOString(), version: 1 },
      anna.actor,
      opts,
    );
    expect(moved).toMatchObject({
      id: visit.id,
      version: 2,
      startsAt: at("2030-02-12", "09:00").toISOString(),
      roomId: visit.roomId,
    });

    const stored = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: true, reminders: true },
    });
    const event = stored.events.find((e) => e.type === "rescheduled")!;
    expect(event.before).toMatchObject({ startsAt: visit.startsAt });
    expect(event.after).toMatchObject({ startsAt: moved.startsAt });
    const reminders = Object.fromEntries(
      stored.reminders.map((r) => [r.kind, r]),
    );
    expect(reminders.appointment_day_before).toMatchObject({
      status: "pending",
      sendAt: at("2030-02-11", "18:00"),
    });
    expect(reminders.reschedule).toMatchObject({ status: "pending" });
    expect(reminders.booking_confirmation.status).toBe("skipped");

    // A small shift overlapping its own old time works (own occupancy ignored).
    await expect(
      rescheduleAppointment(
        visit.id,
        { startsAt: at("2030-02-12", "09:15").toISOString() },
        anna.actor,
        opts,
      ),
    ).resolves.toMatchObject({ version: 3 });
  });

  it("is atomic: a taken target leaves the visit unchanged", async () => {
    const visit = await book(anna, anna.petIds[1], "2030-02-13", "09:00");
    await book("staff", other.petIds[0], "2030-02-13", "11:00");

    expect(
      await errorOf(
        rescheduleAppointment(
          visit.id,
          { startsAt: at("2030-02-13", "11:00").toISOString() },
          anna.actor,
          opts,
        ),
      ),
    ).toMatchObject({ code: "SLOT_TAKEN" });
    expect(
      await errorOf(
        rescheduleAppointment(
          visit.id,
          { startsAt: at("2030-02-13", "12:00").toISOString(), version: 5 },
          anna.actor,
          opts,
        ),
      ),
    ).toMatchObject({ code: "VERSION_CONFLICT" });

    const stored = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: true },
    });
    expect(stored.startsAt).toEqual(at("2030-02-13", "09:00"));
    expect(stored.version).toBe(1);
    expect(stored.events).toHaveLength(1);

    // Staff may move it to another doctor.
    await expect(
      rescheduleAppointment(
        visit.id,
        { startsAt: at("2030-02-13", "11:00").toISOString(), doctorId: D2 },
        RECEPTION,
        opts,
      ),
    ).resolves.toMatchObject({ doctorId: D2, version: 2 });
  });
});

describe("urgent visits (plan 7.6)", () => {
  it("lists doctor conflicts, then books once they are moved", async () => {
    const regular = await book("staff", other.petIds[1], "2030-02-14", "10:00");
    const urgent = {
      petId: anna.petIds[2],
      visitTypeId: GENERAL,
      doctorId: D1,
      startsAt: at("2030-02-14", "10:10").toISOString(), // off the grid on purpose
      reason: "Hit by a car",
    };

    const error = await errorOf(
      createUrgentAppointment(urgent, RECEPTION, opts),
    );
    expect(error).toMatchObject({ status: 409, code: "CONFLICTS_PRESENT" });
    expect(error.details).toEqual({
      conflicts: [
        expect.objectContaining({ id: regular.id, kind: "doctor", version: 1 }),
      ],
    });

    await rescheduleAppointment(
      regular.id,
      { startsAt: at("2030-02-14", "11:00").toISOString(), version: 1 },
      RECEPTION,
      opts,
    );
    const created = await createUrgentAppointment(urgent, RECEPTION, opts);
    expect(created).toMatchObject({
      isUrgent: true,
      startsAt: urgent.startsAt,
      status: "confirmed",
    });
    expect(
      await prisma.auditLog.count({
        where: { action: "appointment.urgent_created", entityId: created.id },
      }),
    ).toBe(1);
  });

  it("lists room conflicts when every suitable room is taken", async () => {
    // Both consultation rooms are used at 10:00 by other doctors.
    const a = await book("staff", other.petIds[0], "2030-02-15", "10:00", D2);
    const b = await book(
      "staff",
      other.petIds[1],
      "2030-02-15",
      "10:00",
      "seed-doctor-3",
      "seed-visit-follow-up",
    );

    const error = await errorOf(
      createUrgentAppointment(
        {
          petId: anna.petIds[2],
          visitTypeId: GENERAL,
          doctorId: D1,
          startsAt: at("2030-02-15", "10:00").toISOString(),
        },
        RECEPTION,
        opts,
      ),
    );
    expect(error).toMatchObject({ code: "CONFLICTS_PRESENT" });
    expect(
      (error.details as { conflicts: { id: string; kind: string }[] }).conflicts
        .map((c) => [c.id, c.kind])
        .sort(),
    ).toEqual(
      [
        [a.id, "room"],
        [b.id, "room"],
      ].sort(),
    );
  });

  it("is staff only", async () => {
    expect(
      await errorOf(
        createUrgentAppointment(
          {
            petId: anna.petIds[0],
            visitTypeId: GENERAL,
            doctorId: D1,
            startsAt: at("2030-02-15", "15:00").toISOString(),
          },
          anna.actor,
          opts,
        ),
      ),
    ).toMatchObject({ status: 403 });
  });
});
