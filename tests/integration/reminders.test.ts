/**
 * Reminder outbox and sender (plan 7.7). Other test files leave pending
 * reminders in 2030 and the seed in the near future; this file works in
 * 2028 and asserts only on its own clients' reminders.
 */
import { afterAll, describe, expect, it } from "vitest";

import { bookAppointment, cancelAppointment } from "../../server/appointments";
import { prisma } from "../../server/db/prisma";
import type { EmailMessage } from "../../server/email/sender";
import {
  enqueueVaccinationReminder,
  sendDueReminders,
} from "../../server/reminders";
import {
  RECEPTION,
  at,
  createTestClient,
  removeAppointmentsOf,
  type TestClient,
} from "./fixtures";

const NOW = new Date("2028-05-01T08:00:00Z"); // Monday
const MIN = 60_000;
const clients: TestClient[] = [];

afterAll(async () => {
  await removeAppointmentsOf(clients.map((c) => c.clientId));
  await prisma.$disconnect();
});

async function setup() {
  const client = await createTestClient({ pets: 1 });
  clients.push(client);
  return client;
}

function bookFor(client: TestClient, date: string, time: string) {
  return bookAppointment(
    {
      petId: client.petIds[0],
      visitTypeId: "seed-visit-general",
      doctorId: "seed-doctor-2",
      startsAt: at(date, time).toISOString(),
    },
    RECEPTION,
    { now: NOW },
  );
}

/** A fake mailbox; `failFor` addresses throw like an SMTP error. */
function mailbox(failFor: string[] = []) {
  const messages: EmailMessage[] = [];
  return {
    messages,
    to: (email: string) => messages.filter((m) => m.to === email),
    send: async (message: EmailMessage) => {
      if (failFor.includes(message.to)) throw new Error("SMTP 451 try later");
      messages.push(message);
    },
  };
}

async function remindersOf(appointmentId: string) {
  const rows = await prisma.reminder.findMany({ where: { appointmentId } });
  return Object.fromEntries(rows.map((r) => [r.kind, r]));
}

describe("sendDueReminders", () => {
  it("sends due reminders once, even when cron runs twice", async () => {
    const client = await setup();
    const visit = await bookFor(client, "2028-05-10", "09:00");
    const box = mailbox();

    // Large batches: seeded reminders (due earlier) are processed first.
    await sendDueReminders({
      now: new Date(NOW.getTime() + MIN),
      send: box.send,
      batchSize: 500,
    });
    await sendDueReminders({
      now: new Date(NOW.getTime() + 2 * MIN),
      send: box.send,
      batchSize: 500,
    });

    expect(box.to(client.email).map((m) => m.subject)).toEqual([
      "Potwierdzenie wizyty – VetSlot Demo Clinic",
    ]);
    const reminders = await remindersOf(visit.id);
    expect(reminders.booking_confirmation).toMatchObject({
      status: "sent",
      attempts: 1,
    });
    // The day-before reminder is not due yet: 18:00 local on 9 May (CEST).
    expect(reminders.appointment_day_before).toMatchObject({
      status: "pending",
      sendAt: new Date("2028-05-09T16:00:00Z"),
    });

    await sendDueReminders({
      now: new Date("2028-05-09T16:00:00Z"),
      send: box.send,
      batchSize: 500,
    });
    const [dayBefore] = box.to(client.email).slice(1);
    expect(dayBefore.subject).toContain("jutrzejszej wizycie");
    expect(dayBefore.text).toContain("godz. 09:00");
    expect(dayBefore.text).toContain("VetSlot Demo Clinic");
    expect(dayBefore.text).not.toContain("Pet 0"); // no pet details
  });

  it("never sends one reminder twice from overlapping runs", async () => {
    const client = await setup();
    await bookFor(client, "2028-05-11", "09:00");
    const box = mailbox();
    const now = new Date(NOW.getTime() + MIN);

    await Promise.all(
      Array.from({ length: 4 }, () =>
        sendDueReminders({ now, send: box.send, batchSize: 500 }),
      ),
    );
    expect(box.to(client.email)).toHaveLength(1);
  });

  it("retries failures with a delay and gives up after 3 attempts", async () => {
    const client = await setup();
    const visit = await bookFor(client, "2028-05-12", "09:00");
    const box = mailbox([client.email]);
    const run = (offsetMin: number) =>
      sendDueReminders({
        now: new Date(NOW.getTime() + offsetMin * MIN),
        send: box.send,
        batchSize: 500,
      });
    const confirmation = async () =>
      (await remindersOf(visit.id)).booking_confirmation;

    await run(1);
    expect(await confirmation()).toMatchObject({
      status: "pending",
      attempts: 1,
      lastError: "SMTP 451 try later",
      sendAt: new Date(NOW.getTime() + 6 * MIN),
    });
    await run(2); // not due again yet
    expect((await confirmation()).attempts).toBe(1);

    await run(6);
    expect(await confirmation()).toMatchObject({
      status: "pending",
      attempts: 2,
    });
    await run(16);
    expect(await confirmation()).toMatchObject({
      status: "failed",
      attempts: 3,
    });
    await run(60);
    expect((await confirmation()).attempts).toBe(3);
  });

  it("times out a hanging send, counts it as a failure and keeps the queue moving", async () => {
    const hanging = await setup();
    const fine = await setup();
    const hangingVisit = await bookFor(hanging, "2028-05-16", "09:00");
    await bookFor(fine, "2028-05-16", "10:00");
    const box = mailbox();

    await sendDueReminders({
      now: new Date(NOW.getTime() + MIN),
      batchSize: 500,
      sendTimeoutMs: 50,
      send: (message) =>
        message.to === hanging.email
          ? new Promise<void>(() => {}) // never settles
          : box.send(message),
    });

    expect(
      (await remindersOf(hangingVisit.id)).booking_confirmation,
    ).toMatchObject({
      status: "pending",
      attempts: 1,
      lastError: "E-mail send timed out after 50 ms",
    });
    expect(box.to(fine.email)).toHaveLength(1);
  });

  it("skips reminders that are no longer relevant and sends the cancellation", async () => {
    const client = await setup();
    const kept = await bookFor(client, "2028-05-15", "09:00");
    const cancelled = await bookFor(client, "2028-05-15", "11:00");
    await cancelAppointment(
      cancelled.id,
      { reason: "Owner called" },
      RECEPTION,
      {
        now: NOW,
      },
    );
    // A visit cancelled behind the service's back still has pending reminders.
    await prisma.appointment.update({
      where: { id: kept.id },
      data: { status: "cancelled" },
    });

    const box = mailbox();
    await sendDueReminders({
      now: new Date("2028-05-14T16:00:00Z"),
      send: box.send,
      batchSize: 500,
    });

    // Cancelling skipped the unsent confirmation, so only the cancellation goes out.
    expect(box.to(client.email).map((m) => m.subject)).toEqual([
      "Odwołanie wizyty – VetSlot Demo Clinic",
    ]);
    const keptReminders = await remindersOf(kept.id);
    expect(keptReminders.booking_confirmation.status).toBe("skipped");
    expect(keptReminders.appointment_day_before.status).toBe("skipped");
    const cancelledReminders = await remindersOf(cancelled.id);
    expect(cancelledReminders.cancellation.status).toBe("sent");
    expect(cancelledReminders.appointment_day_before.status).toBe("skipped");
    expect(cancelledReminders.booking_confirmation.status).toBe("skipped");
  });
});

describe("vaccination reminders", () => {
  it("are queued 7 days before the due date at 09:00 and sent then", async () => {
    const client = await setup();
    const vaccination = await prisma.vaccination.create({
      data: {
        petId: client.petIds[0],
        vaccineName: "Rabies",
        administeredOn: new Date("2027-06-20T00:00:00Z"),
        nextDueOn: new Date("2028-06-20T00:00:00Z"),
        createdById: RECEPTION.userId,
      },
    });
    const target = {
      vaccinationId: vaccination.id,
      nextDueOn: "2028-06-20",
      toEmail: client.email,
    };
    await enqueueVaccinationReminder(prisma, target, "Europe/Warsaw", NOW);

    const reminder = await prisma.reminder.findFirstOrThrow({
      where: { vaccinationId: vaccination.id },
    });
    expect(reminder).toMatchObject({
      kind: "vaccination_due",
      status: "pending",
      sendAt: new Date("2028-06-13T07:00:00Z"),
    });

    const box = mailbox();
    await sendDueReminders({
      now: new Date("2028-06-13T07:00:00Z"),
      send: box.send,
      batchSize: 500,
    });
    const [message] = box.to(client.email);
    expect(message.subject).toBe(
      "Zbliża się termin szczepienia – VetSlot Demo Clinic",
    );
    expect(message.text).toContain("20 czerwca 2028");
    expect(message.text).not.toContain("Rabies");

    // A due date already within 7 days queues nothing new and skips pending ones.
    await enqueueVaccinationReminder(
      prisma,
      { ...target, nextDueOn: "2028-05-03" },
      "Europe/Warsaw",
      NOW,
    );
    expect(
      (
        await prisma.reminder.findFirstOrThrow({
          where: { vaccinationId: vaccination.id },
        })
      ).status,
    ).toBe("sent");

    await prisma.reminder.deleteMany({
      where: { vaccinationId: vaccination.id },
    });
    await prisma.vaccination.delete({ where: { id: vaccination.id } });
  });
});
