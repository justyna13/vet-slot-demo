/** Test data helpers for integration tests (seeded catalogue + own clients). */
import { randomUUID } from "node:crypto";

import { PetSpecies } from "../../generated/prisma/enums";
import type { Actor } from "../../server/appointments";
import { prisma } from "../../server/db/prisma";
import { localTimeToUtc } from "../../server/time/clinic-time";

export const ZONE = "Europe/Warsaw";

export const RECEPTION: Actor = {
  userId: "seed-user-reception",
  role: "reception",
};

/** Instant of clinic-local "HH:MM" on a `YYYY-MM-DD` date. */
export function at(date: string, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  return new Date(localTimeToUtc(date, h * 60 + m, ZONE));
}

export type TestClient = {
  actor: Actor;
  clientId: string;
  userId: string;
  email: string;
  petIds: string[];
};

/**
 * A fresh client account with `pets` pets. Users are not deleted after the
 * tests (audit rows reference them); the test database is reset per run.
 */
export async function createTestClient(
  options: {
    pets?: number;
    emailVerified?: boolean;
    phone?: string | null;
  } = {},
): Promise<TestClient> {
  const runId = randomUUID().slice(0, 12);
  const userId = `test-user-${runId}`;
  const clientId = `test-profile-${runId}`;
  const email = `client-${runId}@example.test`;

  await prisma.user.create({
    data: {
      id: userId,
      name: "Test Client",
      email,
      emailVerified: options.emailVerified ?? true,
      role: "client",
    },
  });
  await prisma.clientProfile.create({
    data: {
      id: clientId,
      userId,
      firstName: "Test",
      lastName: "Client",
      phone: options.phone === undefined ? "+48500000000" : options.phone,
      privacyAcceptedAt: new Date(),
    },
  });
  const petIds = Array.from(
    { length: options.pets ?? 1 },
    (_, i) => `test-pet-${runId}-${i}`,
  );
  await prisma.pet.createMany({
    data: petIds.map((id, i) => ({
      id,
      clientId,
      name: `Pet ${i}`,
      species: PetSpecies.dog,
    })),
  });

  return {
    actor: { userId, role: "client", clientId },
    clientId,
    userId,
    email,
    petIds,
  };
}

/** Removes appointments (events and reminders cascade) of the given clients. */
export async function removeAppointmentsOf(clientIds: string[]) {
  await prisma.appointment.deleteMany({
    where: { clientId: { in: clientIds } },
  });
}

/** Captures the error of a promise that is expected to reject. */
export async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { status?: number; code?: string; details?: unknown };
  }
  throw new Error("Expected the promise to reject.");
}
