/**
 * Plan section 13: booking and reschedule are atomic, and audit rows are
 * written in the same transaction. The audit write is the last step of
 * both services; making it fail must roll back everything before it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ fail: false }));

vi.mock("../../server/audit", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../server/audit")>();
  return {
    ...original,
    writeAudit: async (...args: Parameters<typeof original.writeAudit>) => {
      if (state.fail) throw new Error("audit write failed (test)");
      return original.writeAudit(...args);
    },
  };
});

import {
  bookAppointment,
  rescheduleAppointment,
} from "../../server/appointments";
import { prisma } from "../../server/db/prisma";
import {
  RECEPTION,
  at,
  createTestClient,
  errorOf,
  removeAppointmentsOf,
  type TestClient,
} from "./fixtures";

const NOW = new Date("2030-03-08T09:00:00Z");
let client: TestClient;

beforeAll(async () => {
  client = await createTestClient({ pets: 2 });
});

afterAll(async () => {
  state.fail = false;
  await removeAppointmentsOf([client.clientId]);
  await prisma.$disconnect();
});

describe("transaction atomicity", () => {
  it("a failing audit write rolls back the booking, its event and reminders", async () => {
    state.fail = true;
    const error = await errorOf(
      bookAppointment(
        {
          petId: client.petIds[0],
          visitTypeId: "seed-visit-general",
          doctorId: "seed-doctor-1",
          startsAt: at("2030-03-11", "09:00").toISOString(),
        },
        RECEPTION,
        { now: NOW },
      ),
    );
    state.fail = false;

    expect(String(error)).toContain("audit write failed");
    expect(
      await prisma.appointment.count({ where: { clientId: client.clientId } }),
    ).toBe(0);
    expect(
      await prisma.reminder.count({ where: { toEmail: client.email } }),
    ).toBe(0);
  });

  it("a failing audit write leaves a rescheduled visit, events and reminders unchanged", async () => {
    const visit = await bookAppointment(
      {
        petId: client.petIds[1],
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-1",
        startsAt: at("2030-03-12", "09:00").toISOString(),
      },
      RECEPTION,
      { now: NOW },
    );
    const before = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: true, reminders: { orderBy: { kind: "asc" } } },
    });

    state.fail = true;
    const error = await errorOf(
      rescheduleAppointment(
        visit.id,
        {
          startsAt: at("2030-03-13", "10:00").toISOString(),
          doctorId: "seed-doctor-2",
        },
        RECEPTION,
        { now: NOW },
      ),
    );
    state.fail = false;

    expect(String(error)).toContain("audit write failed");
    const after = await prisma.appointment.findUniqueOrThrow({
      where: { id: visit.id },
      include: { events: true, reminders: { orderBy: { kind: "asc" } } },
    });
    expect(after).toEqual(before);
  });
});
