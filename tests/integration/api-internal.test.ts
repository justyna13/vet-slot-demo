/**
 * Internal endpoints (bearer secrets) and the demo-mode limits for demo
 * staff (plan 9.5). The reminder sender and the demo reset are mocked: the
 * real ones would consume reminders and wipe data that other test files
 * use in parallel (the sender has its own tests; the reset was checked by
 * hand against the test database, see ADR-016).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendDueReminders: vi.fn(async () => ({
    sent: 2,
    retried: 1,
    failed: 0,
    skipped: 3,
  })),
  resetDemoData: vi.fn(async () => ({ tables: 22 })),
}));
vi.mock("../../server/reminders/send", () => ({
  sendDueReminders: mocks.sendDueReminders,
}));
vi.mock("../../server/demo/reset", () => ({
  resetDemoData: mocks.resetDemoData,
}));

import * as catalog from "../../server/admin/catalog";
import * as schedule from "../../server/admin/schedule";
import { updateSettings } from "../../server/admin/settings";
import { buildOpenApiDocument } from "../../server/api/openapi";
import { allEndpoints } from "../../server/api/registry";
import {
  resetDemo,
  runReminderCron,
} from "../../server/api/endpoints/internal";
import { DEMO_USERS } from "../../server/auth/demo";
import type { AuthSession } from "../../server/auth/session";
import { prisma } from "../../server/db/prisma";
import { banUser } from "../../server/users/manage";
import { resetStaffTwoFactor, setUserRole } from "../../server/users/roles";
import { call } from "./api-client";
import { errorOf } from "./fixtures";

const CRON = "cron-secret-for-tests-0123456789abcdef";
const RESET = "reset-secret-for-tests-0123456789abcdef";
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("POST /internal/cron/reminders", () => {
  it("runs the sender only with the right bearer secret", async () => {
    vi.stubEnv("CRON_SECRET", CRON);
    for (const headers of [
      {},
      bearer("wrong"),
      bearer(`${CRON}x`),
      { authorization: CRON },
    ]) {
      expect(await call(runReminderCron, { headers })).toMatchObject({
        status: 401,
        body: { error: { code: "UNAUTHENTICATED" } },
      });
    }
    expect(mocks.sendDueReminders).not.toHaveBeenCalled();

    expect(
      await call(runReminderCron, { headers: bearer(CRON) }),
    ).toMatchObject({
      status: 200,
      body: { sent: 2, retried: 1, failed: 0, skipped: 3 },
    });
    expect(mocks.sendDueReminders).toHaveBeenCalledTimes(1);
  });

  it("rejects every call when the secret is not configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call(runReminderCron, { headers: bearer("") })).status).toBe(
      401,
    );
    expect(
      (await call(runReminderCron, { headers: bearer("undefined") })).status,
    ).toBe(401);
    expect(mocks.sendDueReminders).not.toHaveBeenCalled();
  });
});

describe("POST /internal/demo/reset", () => {
  it("does not exist outside demo mode, even with the secret", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("DEMO_RESET_SECRET", RESET);
    expect(await call(resetDemo, { headers: bearer(RESET) })).toMatchObject({
      status: 404,
    });
    expect(mocks.resetDemoData).not.toHaveBeenCalled();
  });

  it("resets in demo mode with its own secret only", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("DEMO_RESET_SECRET", RESET);
    vi.stubEnv("CRON_SECRET", CRON);
    expect((await call(resetDemo, { headers: bearer(CRON) })).status).toBe(401);
    expect(await call(resetDemo, { headers: bearer(RESET) })).toMatchObject({
      status: 200,
      body: { tables: 22 },
    });
    expect(mocks.resetDemoData).toHaveBeenCalledTimes(1);
  });

  it("documents the bearer schemes in OpenAPI", () => {
    const paths = buildOpenApiDocument(allEndpoints).paths;
    expect(paths["/api/v1/internal/cron/reminders"].post).toMatchObject({
      security: [{ cronSecret: [] }],
    });
    expect(paths["/api/v1/internal/demo/reset"].post).toMatchObject({
      security: [{ demoResetSecret: [] }],
      responses: { "404": expect.anything(), "401": expect.anything() },
    });
  });
});

describe("demo staff limits", () => {
  const demoAdmin = {
    actor: { userId: DEMO_USERS.admin.id, role: "admin" as const },
  };
  const demoSession = {
    user: { id: DEMO_USERS.admin.id, role: "admin" },
    session: { createdAt: new Date(), twoFactorVerified: true },
  } as unknown as AuthSession;

  it("blocks deleting, deactivating, settings and bans in demo mode", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    const restricted: (() => Promise<unknown>)[] = [
      () => catalog.deleteDoctor("seed-doctor-1", demoAdmin),
      () => catalog.deleteRoom("seed-room-1", demoAdmin),
      () => catalog.deleteVisitType("seed-visit-general", demoAdmin),
      () =>
        catalog.deleteSpecialization("seed-specialization-general", demoAdmin),
      () => schedule.deleteWorkingHours("any", demoAdmin),
      () => schedule.deleteTimeOff("any", demoAdmin),
      () => schedule.deleteRoomBlock("any", demoAdmin),
      () => catalog.updateDoctor("seed-doctor-1", { active: false }, demoAdmin),
      () => catalog.updateRoom("seed-room-1", { active: false }, demoAdmin),
      () =>
        catalog.updateVisitType(
          "seed-visit-general",
          { active: false },
          demoAdmin,
        ),
      () => updateSettings({ minNoticeMin: 0 }, demoAdmin),
      () => banUser(demoSession, "seed-user-client-2", { reason: "x" }),
      () => setUserRole(demoSession, "seed-user-client-2", "admin"),
      () => resetStaffTwoFactor(demoSession, "seed-user-client-2"),
    ];
    for (const attempt of restricted) {
      expect(await errorOf(Promise.resolve().then(attempt))).toMatchObject({
        status: 403,
        code: "FORBIDDEN",
        details: { reason: "DEMO_RESTRICTED" },
      });
    }
    // Harmless edits stay possible (this one fails later, on the missing id).
    expect(
      await errorOf(
        Promise.resolve().then(() =>
          catalog.updateRoom("missing", { active: true }, demoAdmin),
        ),
      ),
    ).toMatchObject({ status: 404 });
    expect(
      (
        await prisma.doctor.findUniqueOrThrow({
          where: { id: "seed-doctor-1" },
        })
      ).active,
    ).toBe(true);
  });

  it("does not apply outside demo mode", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    expect(
      await errorOf(
        Promise.resolve().then(() => catalog.deleteRoom("missing", demoAdmin)),
      ),
    ).toMatchObject({ status: 404 });
  });
});
