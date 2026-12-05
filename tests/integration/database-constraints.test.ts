import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

import { mapPostgresError } from "../../server/db/errors";

const petOwners = {
  "seed-pet-1": "seed-profile-1",
  "seed-pet-2": "seed-profile-2",
  "seed-pet-3": "seed-profile-2",
  "seed-pet-4": "seed-profile-3",
  "seed-pet-5": "seed-profile-3",
  "seed-pet-6": "seed-profile-3",
} as const;

type PetId = keyof typeof petOwners;
type AppointmentFixture = {
  id: string;
  doctorId: string;
  roomId: string;
  petId: PetId;
  startsAt: Date;
  endsAt: Date;
};

const insertedIds: string[] = [];
let pool: Pool;

function getTestConnectionString() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is required for PostgreSQL integration tests.",
    );
  }

  const url = new URL(databaseUrl);
  url.searchParams.delete("schema");
  return url.toString();
}

async function insertAppointment(fixture: AppointmentFixture) {
  const occupiedUntil = new Date(fixture.endsAt.getTime() + 10 * 60_000);

  await pool.query(
    `INSERT INTO appointments (
      id, client_id, pet_id, visit_type_id, doctor_id, room_id,
      starts_at, ends_at, occupied_until, status, created_by, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'confirmed', $10, now())`,
    [
      fixture.id,
      petOwners[fixture.petId],
      fixture.petId,
      "seed-visit-general",
      fixture.doctorId,
      fixture.roomId,
      fixture.startsAt,
      fixture.endsAt,
      occupiedUntil,
      "seed-user-reception",
    ],
  );

  insertedIds.push(fixture.id);
}

function appointment(
  date: Date,
  options: Partial<Omit<AppointmentFixture, "id" | "startsAt" | "endsAt">> = {},
): AppointmentFixture {
  const startsAt = new Date(date);
  const endsAt = new Date(startsAt.getTime() + 30 * 60_000);

  return {
    id: `test-appointment-${randomUUID()}`,
    doctorId: options.doctorId ?? "seed-doctor-1",
    roomId: options.roomId ?? "seed-room-1",
    petId: options.petId ?? "seed-pet-1",
    startsAt,
    endsAt,
  };
}

async function expectExclusionViolation(
  fixture: AppointmentFixture,
  constraint: string,
) {
  let caughtError: unknown;

  try {
    await insertAppointment(fixture);
  } catch (error) {
    caughtError = error;
  }

  expect(caughtError).toMatchObject({
    code: "23P01",
    constraint,
  });
  expect(mapPostgresError(caughtError)).toMatchObject({
    code:
      constraint === "appointments_no_pet_overlap" ? "PET_BUSY" : "SLOT_TAKEN",
    status: 409,
  });
}

beforeAll(async () => {
  pool = new Pool({ connectionString: getTestConnectionString() });
});

afterEach(async () => {
  if (insertedIds.length > 0) {
    await pool.query("DELETE FROM appointments WHERE id = ANY($1::text[])", [
      insertedIds.splice(0),
    ]);
  }
});

afterAll(async () => {
  await pool.end();
});

describe("PostgreSQL database constraints", () => {
  it("applies btree_gist and all three appointment exclusions", async () => {
    const extensions = await pool.query(
      "SELECT extname FROM pg_extension WHERE extname = 'btree_gist'",
    );
    const exclusions = await pool.query(
      `SELECT conname FROM pg_constraint
       WHERE contype = 'x'
       AND conname IN (
         'appointments_no_doctor_overlap',
         'appointments_no_room_overlap',
         'appointments_no_pet_overlap'
       )`,
    );

    expect(extensions.rows).toHaveLength(1);
    expect(exclusions.rows.map((row) => row.conname).sort()).toEqual([
      "appointments_no_doctor_overlap",
      "appointments_no_pet_overlap",
      "appointments_no_room_overlap",
    ]);
  });

  it("rejects overlaps for doctors, rooms, and pets", async () => {
    const scenarios = [
      {
        constraint: "appointments_no_doctor_overlap",
        first: {
          doctorId: "seed-doctor-1",
          roomId: "seed-room-1",
          petId: "seed-pet-1" as const,
        },
        second: {
          doctorId: "seed-doctor-1",
          roomId: "seed-room-2",
          petId: "seed-pet-2" as const,
        },
      },
      {
        constraint: "appointments_no_room_overlap",
        first: {
          doctorId: "seed-doctor-1",
          roomId: "seed-room-1",
          petId: "seed-pet-1" as const,
        },
        second: {
          doctorId: "seed-doctor-2",
          roomId: "seed-room-1",
          petId: "seed-pet-2" as const,
        },
      },
      {
        constraint: "appointments_no_pet_overlap",
        first: {
          doctorId: "seed-doctor-1",
          roomId: "seed-room-1",
          petId: "seed-pet-1" as const,
        },
        second: {
          doctorId: "seed-doctor-2",
          roomId: "seed-room-2",
          petId: "seed-pet-1" as const,
        },
      },
    ];

    for (const [index, scenario] of scenarios.entries()) {
      const start = new Date(Date.UTC(2040, 0, index + 1, 9));
      const first = appointment(start, scenario.first);
      const second = appointment(
        new Date(start.getTime() + 15 * 60_000),
        scenario.second,
      );

      await insertAppointment(first);
      await expectExclusionViolation(second, scenario.constraint);
    }
  });

  it("allows adjacent reservations at the half-open interval boundary", async () => {
    const start = new Date(Date.UTC(2040, 1, 1, 9));
    const first = appointment(start);
    const doctorAndRoomAdjacent = appointment(
      new Date(start.getTime() + 40 * 60_000),
      { petId: "seed-pet-2" },
    );
    const petAdjacent = appointment(new Date(start.getTime() + 30 * 60_000), {
      doctorId: "seed-doctor-2",
      roomId: "seed-room-2",
      petId: "seed-pet-1",
    });

    await insertAppointment(first);
    await insertAppointment(doctorAndRoomAdjacent);
    await insertAppointment(petAdjacent);

    const result = await pool.query(
      "SELECT id FROM appointments WHERE id = ANY($1::text[])",
      [[first.id, doctorAndRoomAdjacent.id, petAdjacent.id]],
    );
    expect(result.rowCount).toBe(3);
  });

  it("prevents audit-log updates and deletes", async () => {
    const auditId = `test-audit-${randomUUID()}`;

    await pool.query(
      `INSERT INTO audit_log (id, action, entity, entity_id)
       VALUES ($1, 'integration.test', 'audit_log', $1)`,
      [auditId],
    );

    await expect(
      pool.query("UPDATE audit_log SET action = 'changed' WHERE id = $1", [
        auditId,
      ]),
    ).rejects.toMatchObject({ code: "55000" });

    await expect(
      pool.query("DELETE FROM audit_log WHERE id = $1", [auditId]),
    ).rejects.toMatchObject({ code: "55000" });

    const result = await pool.query(
      "SELECT action FROM audit_log WHERE id = $1",
      [auditId],
    );
    expect(result.rows).toEqual([{ action: "integration.test" }]);
  });
});
