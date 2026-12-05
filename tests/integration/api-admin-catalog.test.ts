/**
 * Admin configuration endpoints (plan section 8, "Admin"): CRUD, audit of
 * every mutation, reception read-only access, and the effect on
 * availability. Other test files book on weekdays, so the doctor created
 * here works on Saturdays only, and new rooms stay inactive (an active room
 * could be assigned to another file's booking).
 */
import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as api from "../../server/api/endpoints/admin-catalog";
import {
  bookStaffAppointment,
  getStaffAvailability,
} from "../../server/api/endpoints/staff";
import { prisma } from "../../server/db/prisma";
import { call, signedInAs, type ApiUser } from "./api-client";
import { at, createTestClient, removeAppointmentsOf } from "./fixtures";

let admin: ApiUser;
let reception: ApiUser;
let clientUser: ApiUser;
const runId = randomUUID().slice(0, 8).replace(/-/g, "");
const cleanupClients: string[] = [];

/** A Saturday about three weeks ahead (inside the booking horizon). */
function saturdayAhead(): string {
  let day = DateTime.now().setZone("Europe/Warsaw").plus({ days: 20 });
  while (day.weekday !== 6) day = day.plus({ days: 1 });
  return day.toISODate()!;
}
const SATURDAY = saturdayAhead();

beforeAll(async () => {
  [admin, reception, clientUser] = await Promise.all([
    signedInAs("admin"),
    signedInAs("reception"),
    signedInAs("client"),
  ]);
});

afterAll(async () => {
  await removeAppointmentsOf(cleanupClients);
  await prisma.$disconnect();
});

const auditCount = (action: string, entityId: string) =>
  prisma.auditLog.count({ where: { action, entityId, actorId: admin.userId } });

describe("access", () => {
  it("lets reception read but not write, and keeps clients out", async () => {
    expect((await call(api.adminListDoctors, { as: reception })).status).toBe(
      200,
    );
    expect(
      await call(api.adminCreateRoom, {
        as: reception,
        body: { name: "X", type: "consultation" },
      }),
    ).toMatchObject({ status: 403, body: { error: { code: "FORBIDDEN" } } });
    expect((await call(api.adminGetSettings, { as: reception })).status).toBe(
      403,
    );
    expect((await call(api.adminListRooms, { as: clientUser })).status).toBe(
      403,
    );
    expect((await call(api.adminListRooms)).status).toBe(401);
    const noTwoFactor = await signedInAs("admin", { twoFactor: false });
    expect(
      (await call(api.adminListRooms, { as: noTwoFactor })).body.error.code,
    ).toBe("TWO_FACTOR_REQUIRED");
  });
});

describe("doctors, working hours and time off", () => {
  it("drive availability immediately and are audited", async () => {
    const created = await call(api.adminCreateDoctor, {
      as: admin,
      body: {
        displayName: `Dr Sobota ${runId}`,
        specializationIds: ["seed-specialization-general"],
      },
    });
    expect(created).toMatchObject({
      status: 201,
      body: {
        active: true,
        specializations: [
          { id: "seed-specialization-general", code: "general" },
        ],
      },
    });
    const doctorId = created.body.id as string;
    expect(await auditCount("doctor.created", doctorId)).toBe(1);

    const slots = async () =>
      (
        await call(getStaffAvailability, {
          as: reception,
          query: {
            visitTypeId: "seed-visit-general",
            date: SATURDAY,
            doctorId,
          },
        })
      ).body as { startsAt: string }[];
    expect(await slots()).toEqual([]);

    const hours = await call(api.adminCreateWorkingHours, {
      as: admin,
      body: { doctorId, weekday: 6, startTime: "09:00", endTime: "11:00" },
    });
    expect(hours).toMatchObject({
      status: 201,
      body: { doctorId, weekday: 6, startTime: "09:00", endTime: "11:00" },
    });
    const free = await slots();
    expect(free[0].startsAt).toBe(at(SATURDAY, "09:00").toISOString());
    expect(free.at(-1)!.startsAt).toBe(at(SATURDAY, "10:30").toISOString());

    // Overlap within the same day, an empty interval, an unknown doctor.
    expect(
      await call(api.adminCreateWorkingHours, {
        as: admin,
        body: { doctorId, weekday: 6, startTime: "10:00", endTime: "12:00" },
      }),
    ).toMatchObject({
      status: 409,
      body: {
        error: {
          code: "CONFLICTS_PRESENT",
          details: { conflicts: [{ id: hours.body.id }] },
        },
      },
    });
    expect(
      (
        await call(api.adminCreateWorkingHours, {
          as: admin,
          body: { doctorId, weekday: 6, startTime: "12:00", endTime: "12:00" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(api.adminCreateWorkingHours, {
          as: admin,
          body: {
            doctorId: "nope",
            weekday: 6,
            startTime: "12:00",
            endTime: "13:00",
          },
        })
      ).status,
    ).toBe(404);
    // Touching intervals are allowed.
    const afternoon = await call(api.adminCreateWorkingHours, {
      as: admin,
      body: { doctorId, weekday: 6, startTime: "11:00", endTime: "12:00" },
    });
    expect(afternoon.status).toBe(201);

    const moved = await call(api.adminUpdateWorkingHours, {
      as: admin,
      params: { id: hours.body.id },
      body: { startTime: "08:00" },
    });
    expect(moved.body).toMatchObject({ startTime: "08:00", endTime: "11:00" });
    expect((await slots())[0].startsAt).toBe(
      at(SATURDAY, "08:00").toISOString(),
    );
    const update = await prisma.auditLog.findFirst({
      where: { action: "working_hours.updated", entityId: hours.body.id },
    });
    expect(update?.metadata).toEqual({
      changes: { startTime: { from: "09:00", to: "08:00" } },
    });

    // A booked visit is reported by time off that covers it.
    const owner = await createTestClient();
    cleanupClients.push(owner.clientId);
    const booked = await call(bookStaffAppointment, {
      as: reception,
      body: {
        petId: owner.petIds[0],
        visitTypeId: "seed-visit-general",
        doctorId,
        startsAt: at(SATURDAY, "08:00").toISOString(),
      },
    });
    expect(booked.status).toBe(201);

    const timeOff = await call(api.adminCreateTimeOff, {
      as: admin,
      body: {
        doctorId,
        startsAt: at(SATURDAY, "00:00").toISOString(),
        endsAt: at(SATURDAY, "23:59").toISOString(),
        reason: "Training",
      },
    });
    expect(timeOff).toMatchObject({
      status: 201,
      body: {
        doctorId,
        reason: "Training",
        affectedAppointments: [{ id: booked.body.id }],
      },
    });
    expect(await slots()).toEqual([]);
    expect(
      (
        await call(api.adminListTimeOff, {
          as: reception,
          query: { doctorId },
        })
      ).body,
    ).toHaveLength(1);
    expect(
      (
        await call(api.adminCreateTimeOff, {
          as: admin,
          body: {
            doctorId,
            startsAt: at(SATURDAY, "10:00").toISOString(),
            endsAt: at(SATURDAY, "09:00").toISOString(),
            reason: "Backwards",
          },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(api.adminUpdateTimeOff, {
          as: admin,
          params: { id: timeOff.body.id },
          body: { endsAt: at(SATURDAY, "00:00").toISOString() },
        })
      ).status,
    ).toBe(400);

    // A doctor with visits cannot be deleted; deactivating works.
    expect(
      await call(api.adminDeleteDoctor, {
        as: admin,
        params: { id: doctorId },
      }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: "IN_USE", details: { appointments: 1 } } },
    });
    const deactivated = await call(api.adminUpdateDoctor, {
      as: admin,
      params: { id: doctorId },
      body: { active: false, specializationIds: [] },
    });
    expect(deactivated.body).toMatchObject({
      active: false,
      specializations: [],
    });
    expect(
      (
        await call(api.adminUpdateDoctor, {
          as: admin,
          params: { id: doctorId },
          body: {},
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(api.adminUpdateDoctor, {
          as: admin,
          params: { id: doctorId },
          body: { specializationIds: ["missing"] },
        })
      ).status,
    ).toBe(404);

    for (const target of [
      [api.adminDeleteTimeOff, timeOff.body.id, "time_off.deleted"],
      [api.adminDeleteWorkingHours, hours.body.id, "working_hours.deleted"],
      [api.adminDeleteWorkingHours, afternoon.body.id, "working_hours.deleted"],
    ] as const) {
      expect(
        (await call(target[0], { as: admin, params: { id: target[1] } }))
          .status,
      ).toBe(204);
      expect(await auditCount(target[2], target[1])).toBe(1);
    }
    expect(
      (
        await call(api.adminDeleteWorkingHours, {
          as: admin,
          params: { id: hours.body.id },
        })
      ).status,
    ).toBe(404);

    await removeAppointmentsOf([owner.clientId]);
    expect(
      (
        await call(api.adminDeleteDoctor, {
          as: admin,
          params: { id: doctorId },
        })
      ).status,
    ).toBe(204);
    expect(await auditCount("doctor.deleted", doctorId)).toBe(1);
    expect(await auditCount("doctor.updated", doctorId)).toBe(1);
  });
});

describe("rooms and room blocks", () => {
  it("creates, edits, blocks and deletes a room; protects rooms with visits", async () => {
    const room = await call(api.adminCreateRoom, {
      as: admin,
      body: { name: `Gabinet ${runId}`, type: "procedure", active: false },
    });
    expect(room).toMatchObject({ status: 201, body: { active: false } });
    const roomId = room.body.id as string;
    expect(
      (
        await call(api.adminUpdateRoom, {
          as: admin,
          params: { id: roomId },
          body: { name: `Sala ${runId}` },
        })
      ).body.name,
    ).toBe(`Sala ${runId}`);
    expect(
      (await call(api.adminGetRoom, { as: reception, params: { id: roomId } }))
        .body,
    ).toMatchObject({ id: roomId, type: "procedure" });

    const block = await call(api.adminCreateRoomBlock, {
      as: admin,
      body: {
        roomId,
        startsAt: at(SATURDAY, "08:00").toISOString(),
        endsAt: at(SATURDAY, "12:00").toISOString(),
        reason: "Maintenance",
      },
    });
    expect(block).toMatchObject({
      status: 201,
      body: { roomId, affectedAppointments: [] },
    });
    expect(
      (
        await call(api.adminListRoomBlocks, {
          as: reception,
          query: { roomId, from: at(SATURDAY, "11:00").toISOString() },
        })
      ).body,
    ).toHaveLength(1);
    expect(
      (
        await call(api.adminUpdateRoomBlock, {
          as: admin,
          params: { id: block.body.id },
          body: { reason: "Painting" },
        })
      ).body.reason,
    ).toBe("Painting");
    expect(
      (
        await call(api.adminDeleteRoomBlock, {
          as: admin,
          params: { id: block.body.id },
        })
      ).status,
    ).toBe(204);

    expect(
      (await call(api.adminDeleteRoom, { as: admin, params: { id: roomId } }))
        .status,
    ).toBe(204);
    expect(await auditCount("room.created", roomId)).toBe(1);
    expect(await auditCount("room.updated", roomId)).toBe(1);
    expect(await auditCount("room.deleted", roomId)).toBe(1);

    expect(
      await call(api.adminDeleteRoom, {
        as: admin,
        params: { id: "seed-room-1" },
      }),
    ).toMatchObject({ status: 409, body: { error: { code: "IN_USE" } } });
  });
});

describe("visit types and specializations", () => {
  it("enforces unique codes and references", async () => {
    const specialization = await call(api.adminCreateSpecialization, {
      as: admin,
      body: { code: `cardio_${runId}` },
    });
    expect(specialization.status).toBe(201);
    const specializationId = specialization.body.id as string;
    expect(
      await call(api.adminCreateSpecialization, {
        as: admin,
        body: { code: `cardio_${runId}` },
      }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: "ALREADY_EXISTS" } },
    });
    expect(
      (
        await call(api.adminCreateSpecialization, {
          as: admin,
          body: { code: "Not A Code" },
        })
      ).status,
    ).toBe(400);

    const visitType = await call(api.adminCreateVisitType, {
      as: admin,
      body: {
        code: `echo_${runId}`,
        durationMin: 45,
        roomType: "procedure",
        requiredSpecializationId: specializationId,
        priceCents: 30000,
        active: false,
      },
    });
    expect(visitType).toMatchObject({
      status: 201,
      body: {
        bufferMin: 0,
        active: false,
        requiredSpecializationId: specializationId,
      },
    });
    const visitTypeId = visitType.body.id as string;

    expect(
      await call(api.adminCreateVisitType, {
        as: admin,
        body: {
          code: "general_checkup",
          durationMin: 30,
          roomType: "consultation",
          priceCents: 1,
        },
      }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: "ALREADY_EXISTS" } },
    });
    expect(
      (
        await call(api.adminCreateVisitType, {
          as: admin,
          body: {
            code: `x_${runId}`,
            durationMin: 30,
            roomType: "consultation",
            priceCents: 1,
            requiredSpecializationId: "missing",
          },
        })
      ).status,
    ).toBe(404);

    // A specialization required by a visit type stays.
    expect(
      await call(api.adminDeleteSpecialization, {
        as: admin,
        params: { id: specializationId },
      }),
    ).toMatchObject({ status: 409, body: { error: { code: "IN_USE" } } });

    const edited = await call(api.adminUpdateVisitType, {
      as: admin,
      params: { id: visitTypeId },
      body: { priceCents: 32000, requiredSpecializationId: null },
    });
    expect(edited.body).toMatchObject({
      priceCents: 32000,
      requiredSpecializationId: null,
    });
    const audit = await prisma.auditLog.findFirst({
      where: { action: "visit_type.updated", entityId: visitTypeId },
    });
    expect(audit?.metadata).toEqual({
      changes: {
        priceCents: { from: 30000, to: 32000 },
        requiredSpecializationId: { from: specializationId, to: null },
      },
    });
    expect(
      (await call(api.adminListVisitTypes, { as: reception })).body.map(
        (v: { id: string }) => v.id,
      ),
    ).toContain(visitTypeId);

    expect(
      (
        await call(api.adminDeleteVisitType, {
          as: admin,
          params: { id: visitTypeId },
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await call(api.adminUpdateSpecialization, {
          as: admin,
          params: { id: specializationId },
          body: { code: `cardiology_${runId}` },
        })
      ).body.code,
    ).toBe(`cardiology_${runId}`);
    expect(
      (
        await call(api.adminDeleteSpecialization, {
          as: admin,
          params: { id: specializationId },
        })
      ).status,
    ).toBe(204);
    expect(
      await call(api.adminDeleteVisitType, {
        as: admin,
        params: { id: "seed-visit-general" },
      }),
    ).toMatchObject({ status: 409, body: { error: { code: "IN_USE" } } });
  });
});

describe("settings", () => {
  it("reads and changes settings with an audited diff; the time zone is read-only", async () => {
    const current = await call(api.adminGetSettings, { as: admin });
    expect(current).toMatchObject({
      status: 200,
      body: { timezone: "Europe/Warsaw", slotStepMin: 15 },
    });
    const original = current.body.name as string;

    try {
      const renamed = await call(api.adminUpdateSettings, {
        as: admin,
        body: { name: `Klinika ${runId}` },
      });
      expect(renamed.body.name).toBe(`Klinika ${runId}`);
      const audit = await prisma.auditLog.findFirst({
        where: { action: "settings.updated", actorId: admin.userId },
      });
      expect(audit?.metadata).toEqual({
        changes: { name: { from: original, to: `Klinika ${runId}` } },
      });
    } finally {
      await call(api.adminUpdateSettings, {
        as: admin,
        body: { name: original },
      });
    }

    for (const body of [
      { timezone: "UTC" },
      { slotStepMin: 7 },
      { maxActiveAppointments: 0 },
      {},
    ]) {
      expect(
        (await call(api.adminUpdateSettings, { as: admin, body })).status,
      ).toBe(400);
    }
  });
});
