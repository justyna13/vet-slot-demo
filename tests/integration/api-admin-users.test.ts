/**
 * Admin users, bans, statistics and the audit log (plan section 8,
 * "Admin"). Statistics use data inserted on 2025-03-01 (a Saturday), far
 * outside the seed (±8 weeks around today) and other test files.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as reports from "../../server/api/endpoints/admin-reports";
import * as users from "../../server/api/endpoints/admin-users";
import { getMe } from "../../server/api/endpoints/client";
import { prisma } from "../../server/db/prisma";
import { minutesToTimeOfDay } from "../../server/time/clinic-time";
import {
  PASSWORD,
  call,
  callAuth,
  signedInAs,
  type ApiUser,
} from "./api-client";
import { at, createTestClient, removeAppointmentsOf } from "./fixtures";

let admin: ApiUser;
let reception: ApiUser;
const runId = randomUUID().slice(0, 8);
const cleanupClients: string[] = [];
const cleanupDoctors: string[] = [];

beforeAll(async () => {
  [admin, reception] = await Promise.all([
    signedInAs("admin"),
    signedInAs("reception"),
  ]);
});

afterAll(async () => {
  await removeAppointmentsOf(cleanupClients);
  await prisma.doctor.deleteMany({ where: { id: { in: cleanupDoctors } } });
  await prisma.$disconnect();
});

const signIn = (email: string) =>
  callAuth("/sign-in/email", { email, password: PASSWORD });

describe("users and bans", () => {
  it("bans a user: sessions end, sign-in is refused, unban restores it", async () => {
    const victim = await signedInAs("client");
    expect((await call(getMe, { as: victim })).status).toBe(200);

    const banned = await call(users.banAccount, {
      as: admin,
      params: { id: victim.userId },
      body: { reason: "Abusive messages" },
    });
    expect(banned).toMatchObject({
      status: 200,
      body: {
        id: victim.userId,
        banned: true,
        banReason: "Abusive messages",
        banExpires: null,
      },
    });
    expect((await call(getMe, { as: victim })).status).toBe(401);

    const refused = await signIn(victim.email);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "BANNED_USER" });

    const listed = await call(users.listAllUsers, {
      as: admin,
      query: { search: victim.email.toUpperCase(), banned: "true" },
    });
    expect(listed.body).toEqual({
      total: 1,
      items: [
        expect.objectContaining({
          id: victim.userId,
          role: "client",
          banned: true,
          clientId: victim.clientId,
          anonymized: false,
        }),
      ],
    });

    const lifted = await call(users.unbanAccount, {
      as: admin,
      params: { id: victim.userId },
    });
    expect(lifted.body).toMatchObject({ banned: false, banReason: null });
    expect((await signIn(victim.email)).status).toBe(200);

    expect(
      await prisma.auditLog.count({
        where: {
          entityId: victim.userId,
          actorId: admin.userId,
          action: { in: ["user.banned", "user.unbanned"] },
        },
      }),
    ).toBe(2);

    // The audit log viewer finds both, newest first.
    const log = await call(reports.getAuditLog, {
      as: admin,
      query: { entityId: victim.userId, action: "user.", pageSize: 1 },
    });
    expect(log.body).toEqual({
      total: 2,
      items: [
        expect.objectContaining({
          action: "user.unbanned",
          actorEmail: admin.email,
          entity: "user",
        }),
      ],
    });
    const second = await call(reports.getAuditLog, {
      as: admin,
      query: { entityId: victim.userId, action: "user.", pageSize: 1, page: 2 },
    });
    expect(second.body.items[0]).toMatchObject({
      action: "user.banned",
      metadata: { reason: "Abusive messages", expiresAt: null },
    });
  });

  it("lifts an expired ban at the next sign-in", async () => {
    const victim = await signedInAs("client");
    await prisma.user.update({
      where: { id: victim.userId },
      data: {
        banned: true,
        banReason: "Cooling off",
        banExpires: new Date(Date.now() - 1000),
      },
    });
    expect((await signIn(victim.email)).status).toBe(200);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: victim.userId },
        select: { banned: true, banReason: true },
      }),
    ).toEqual({ banned: false, banReason: null });
  });

  it("rejects bans of oneself, past end dates, unknown users and stale sessions", async () => {
    const victim = await signedInAs("client");
    const ban = (as: ApiUser, id: string, body: object) =>
      call(users.banAccount, { as, params: { id }, body });

    expect((await ban(admin, admin.userId, { reason: "x" })).status).toBe(403);
    expect(
      (
        await ban(admin, victim.userId, {
          reason: "x",
          expiresAt: new Date(Date.now() - 60_000).toISOString(),
        })
      ).status,
    ).toBe(400);
    expect((await ban(admin, "missing", { reason: "x" })).status).toBe(404);
    expect((await ban(admin, victim.userId, {})).status).toBe(400);
    expect((await ban(reception, victim.userId, { reason: "x" })).status).toBe(
      403,
    );

    const stale = await signedInAs("admin");
    await prisma.session.updateMany({
      where: { userId: stale.userId },
      data: { createdAt: new Date(Date.now() - 20 * 60_000) },
    });
    expect(await ban(stale, victim.userId, { reason: "x" })).toMatchObject({
      status: 403,
      body: { error: { code: "REAUTHENTICATION_REQUIRED" } },
    });
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: victim.userId } }))
        .banned,
    ).toBe(false);
  });

  it("is admin-only", async () => {
    expect((await call(users.listAllUsers, { as: reception })).status).toBe(
      403,
    );
    expect((await call(reports.getAuditLog, { as: reception })).status).toBe(
      403,
    );
    expect(
      (
        await call(reports.getAdminStats, {
          as: reception,
          query: { from: "2025-03-01", to: "2025-03-01" },
        })
      ).status,
    ).toBe(403);
  });
});

describe("statistics", () => {
  const DAY = "2025-03-01";

  it("matches inserted data", async () => {
    const doctorId = `stats-doctor-${runId}`;
    cleanupDoctors.push(doctorId);
    await prisma.doctor.create({
      data: {
        id: doctorId,
        displayName: `Dr Stats ${runId}`,
        // Saturday 09:00-13:00, minus 12:30-13:00 off: 210 minutes.
        workingHours: {
          create: {
            weekday: 6,
            startTime: minutesToTimeOfDay(9 * 60),
            endTime: minutesToTimeOfDay(13 * 60),
          },
        },
        timeOff: {
          create: {
            startsAt: at(DAY, "12:30"),
            endsAt: at(DAY, "13:00"),
            reason: "Meeting",
          },
        },
      },
    });
    const owner = await createTestClient({ pets: 4 });
    cleanupClients.push(owner.clientId);
    const visits = [
      ["09:00", "09:30", "completed"],
      ["10:00", "10:30", "no_show"],
      ["11:00", "11:30", "cancelled"],
      ["12:00", "12:30", "confirmed"],
    ] as const;
    await prisma.appointment.createMany({
      data: visits.map(([from, to, status], i) => ({
        clientId: owner.clientId,
        petId: owner.petIds[i],
        visitTypeId: "seed-visit-general",
        doctorId,
        roomId: "seed-room-1",
        startsAt: at(DAY, from),
        endsAt: at(DAY, to),
        occupiedUntil: at(DAY, to),
        status,
        createdById: admin.userId,
      })),
    });

    const stats = await call(reports.getAdminStats, {
      as: admin,
      query: { from: DAY, to: DAY },
    });
    expect(stats.status).toBe(200);
    expect(stats.body).toMatchObject({
      from: DAY,
      to: DAY,
      totals: {
        appointments: 4,
        confirmed: 1,
        completed: 1,
        cancelled: 1,
        noShow: 1,
      },
      cancellationRate: 0.25,
      noShowRate: 0.5,
      topVisitTypes: [
        {
          visitTypeId: "seed-visit-general",
          code: "general_checkup",
          appointments: 3,
        },
      ],
      perDay: [{ date: DAY, appointments: 3, cancelled: 1 }],
    });
    expect(
      stats.body.doctors.find((d: { id: string }) => d.id === doctorId),
    ).toEqual({
      id: doctorId,
      displayName: `Dr Stats ${runId}`,
      appointments: 3,
      bookedMinutes: 90,
      availableMinutes: 210,
      occupancyRate: 0.4286,
    });
  });

  it("validates the range", async () => {
    for (const query of [
      { from: "2025-03-02", to: "2025-03-01" },
      { from: "2024-01-01", to: "2025-03-01" },
      { from: "2025-02-30", to: "2025-03-01" },
      { from: "2025-03-01" },
    ]) {
      expect(
        (await call(reports.getAdminStats, { as: admin, query })).status,
      ).toBe(400);
    }
  });
});
