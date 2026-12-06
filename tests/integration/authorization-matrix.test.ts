/**
 * Authorization matrix (plan 9.4): every endpoint x {anonymous, client A,
 * client B, reception, admin}. The expectations are written out by hand,
 * independent of the endpoint definitions, and the test fails when an
 * endpoint is missing from the table.
 *
 * Cells:
 * - "own": the caller may use it on this resource (status below 400).
 * - "allow": access is granted (anything but 401/403). Staff calls use
 *   missing ids or empty bodies, so they end in 400/404/409 and change
 *   nothing.
 * - 401 / 403 / 404: exactly this status. Client B gets 404 on client A's
 *   resources (IDOR), never their data.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Endpoint } from "../../server/api/endpoint";
import { allEndpoints } from "../../server/api/registry";
import { prisma } from "../../server/db/prisma";
import { call, signedInAs, type ApiUser } from "./api-client";
import { at, removeAppointmentsOf } from "./fixtures";

type Cell = "own" | "allow" | 401 | 403 | 404;
type Row = [
  anonymous: Cell,
  clientA: Cell,
  clientB: Cell,
  reception: Cell,
  admin: Cell,
];

const PUBLIC: Row = ["own", "own", "own", "own", "own"];
const CLIENT: Row = [401, "own", "own", 403, 403];
const CLIENT_A_ONLY: Row = [401, "own", 404, 403, 403];
/** Client A is allowed, but the request fails on a business rule (e.g. the date). */
const CLIENT_A_RULE: Row = [401, "allow", 404, 403, 403];
const STAFF: Row = [401, 403, 403, "allow", "allow"];
const ADMIN: Row = [401, 403, 403, 403, "allow"];
const SECRET: Row = [401, 401, 401, 401, 401];
const HIDDEN: Row = [404, 404, 404, 404, 404];

const MATRIX: Record<string, Row> = {
  "GET /clinic": PUBLIC,
  "GET /visit-types": PUBLIC,

  "GET /me": CLIENT,
  "PATCH /me": CLIENT,
  // Client columns run on throwaway accounts (see `throwaway`).
  "DELETE /me": CLIENT,
  "GET /me/data-export": CLIENT,
  "GET /pets": CLIENT,
  "POST /pets": CLIENT,
  "GET /pets/{id}": CLIENT_A_ONLY,
  "PATCH /pets/{id}": CLIENT_A_ONLY,
  "DELETE /pets/{id}": CLIENT_A_ONLY,
  "GET /pets/{id}/history": CLIENT_A_ONLY,
  "GET /availability": CLIENT_A_ONLY,
  "POST /appointments": CLIENT_A_RULE,
  "GET /appointments/mine": CLIENT,
  "GET /appointments/{id}": CLIENT_A_ONLY,
  "POST /appointments/{id}/cancel": CLIENT_A_ONLY,
  "POST /appointments/{id}/reschedule": CLIENT_A_RULE,

  "GET /staff/calendar": STAFF,
  "GET /staff/availability": STAFF,
  "POST /staff/clients": STAFF,
  "GET /staff/clients": STAFF,
  "GET /staff/clients/{id}": STAFF,
  "POST /staff/clients/{id}/pets": STAFF,
  "GET /staff/pets/{id}": STAFF,
  "PATCH /staff/pets/{id}": STAFF,
  "POST /staff/appointments": STAFF,
  "PATCH /staff/appointments/{id}": STAFF,
  "POST /staff/appointments/{id}/cancel": STAFF,
  "POST /staff/appointments/urgent": STAFF,
  "POST /staff/vaccinations": STAFF,

  // Plan section 3: reception reads the clinic configuration.
  "GET /admin/doctors": STAFF,
  "GET /admin/doctors/{id}": STAFF,
  "GET /admin/rooms": STAFF,
  "GET /admin/rooms/{id}": STAFF,
  "GET /admin/visit-types": STAFF,
  "GET /admin/visit-types/{id}": STAFF,
  "GET /admin/specializations": STAFF,
  "GET /admin/working-hours": STAFF,
  "GET /admin/time-off": STAFF,
  "GET /admin/room-blocks": STAFF,
  "POST /admin/doctors": ADMIN,
  "PATCH /admin/doctors/{id}": ADMIN,
  "DELETE /admin/doctors/{id}": ADMIN,
  "POST /admin/rooms": ADMIN,
  "PATCH /admin/rooms/{id}": ADMIN,
  "DELETE /admin/rooms/{id}": ADMIN,
  "POST /admin/visit-types": ADMIN,
  "PATCH /admin/visit-types/{id}": ADMIN,
  "DELETE /admin/visit-types/{id}": ADMIN,
  "POST /admin/specializations": ADMIN,
  "PATCH /admin/specializations/{id}": ADMIN,
  "DELETE /admin/specializations/{id}": ADMIN,
  "POST /admin/working-hours": ADMIN,
  "PATCH /admin/working-hours/{id}": ADMIN,
  "DELETE /admin/working-hours/{id}": ADMIN,
  "POST /admin/time-off": ADMIN,
  "PATCH /admin/time-off/{id}": ADMIN,
  "DELETE /admin/time-off/{id}": ADMIN,
  "POST /admin/room-blocks": ADMIN,
  "PATCH /admin/room-blocks/{id}": ADMIN,
  "DELETE /admin/room-blocks/{id}": ADMIN,
  "GET /admin/settings": ADMIN,
  "PATCH /admin/settings": ADMIN,
  "GET /admin/users": ADMIN,
  "PATCH /admin/users/{id}/role": ADMIN,
  "DELETE /admin/users/{id}/two-factor": ADMIN,
  "POST /admin/users/{id}/ban": ADMIN,
  "DELETE /admin/users/{id}/ban": ADMIN,
  "GET /admin/stats": ADMIN,
  "GET /admin/audit-log": ADMIN,

  "POST /internal/cron/reminders": SECRET,
  "GET /internal/cron/reminders": SECRET,
  // Demo mode is off in tests: the endpoint does not exist.
  "POST /internal/demo/reset": HIDDEN,
};

/** Endpoints that end the caller's account: clients use a fresh one. */
const THROWAWAY_FOR = new Set(["DELETE /me"]);

const keyOf = (endpoint: Endpoint) =>
  `${endpoint.definition.method} ${endpoint.definition.path}`;

let clientA: ApiUser;
let clientB: ApiUser;
let reception: ApiUser;
let admin: ApiUser;
/** Client A's resources; a far-future date keeps them clear of other tests. */
const ids = {
  pet: "",
  petToDelete: "",
  appointment: "",
  appointmentToCancel: "",
};
const FAR_DAY = "2031-02-12";
const upcomingWeekday = () => {
  const day = new Date(Date.now() + 9 * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

beforeAll(async () => {
  [clientA, clientB, reception, admin] = await Promise.all([
    signedInAs("client"),
    signedInAs("client"),
    signedInAs("reception"),
    signedInAs("admin"),
  ]);
  const pet = (name: string) =>
    prisma.pet.create({
      data: { clientId: clientA.clientId!, name, species: "cat" },
    });
  ids.pet = (await pet("Matrix")).id;
  ids.petToDelete = (await pet("Matrix 2")).id;
  const visit = (time: string, petId: string) =>
    prisma.appointment.create({
      data: {
        clientId: clientA.clientId!,
        petId,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-3",
        roomId: "seed-room-2",
        startsAt: at(FAR_DAY, time),
        endsAt: at(FAR_DAY, `${time.slice(0, 2)}:30`),
        occupiedUntil: at(FAR_DAY, `${time.slice(0, 2)}:30`),
        createdById: clientA.userId,
      },
    });
  ids.appointment = (await visit("10:00", ids.pet)).id;
  ids.appointmentToCancel = (await visit("11:00", ids.pet)).id;
});

afterAll(async () => {
  await removeAppointmentsOf([clientA.clientId!, clientB.clientId!]);
  await prisma.$disconnect();
});

/** Request data per endpoint; the rest use a missing id and no body. */
function requestFor(key: string) {
  const missing = { params: { id: "matrix-missing" } };
  const ownPet = { params: { id: ids.pet } };
  const ownVisit = { params: { id: ids.appointment } };
  const requests: Record<string, object> = {
    "PATCH /me": { body: { marketingConsent: false } },
    "POST /pets": { body: { name: "Matrix new", species: "dog" } },
    "GET /pets/{id}": ownPet,
    "PATCH /pets/{id}": { ...ownPet, body: { notes: "Matrix" } },
    "DELETE /pets/{id}": { params: { id: ids.petToDelete } },
    "GET /pets/{id}/history": ownPet,
    "GET /availability": {
      query: {
        visitTypeId: "seed-visit-general",
        date: upcomingWeekday(),
        petId: ids.pet,
      },
    },
    "POST /appointments": {
      body: {
        petId: ids.pet,
        visitTypeId: "seed-visit-general",
        doctorId: "seed-doctor-1",
        startsAt: at(FAR_DAY, "14:00").toISOString(),
      },
    },
    "GET /appointments/{id}": ownVisit,
    "POST /appointments/{id}/cancel": {
      params: { id: ids.appointmentToCancel },
      body: {},
    },
    "POST /appointments/{id}/reschedule": {
      ...ownVisit,
      body: { startsAt: at(FAR_DAY, "15:00").toISOString() },
    },
  };
  return requests[key] ?? missing;
}

function check(cell: Cell, status: number, label: string) {
  if (cell === "own") {
    expect(status, label).toBeLessThan(400);
  } else if (cell === "allow") {
    expect([401, 403], label).not.toContain(status);
  } else {
    expect(status, label).toBe(cell);
  }
}

describe("authorization matrix", () => {
  it("lists every endpoint exactly once", () => {
    expect(Object.keys(MATRIX).sort()).toEqual(allEndpoints.map(keyOf).sort());
  });

  it("enforces the expected access for every endpoint and role", async () => {
    // Client A goes last, so their changes (cancel, delete) come after the
    // others have tried the same resource.
    const callers = [
      ["anonymous", 0, undefined],
      ["client B", 2, clientB],
      ["reception", 3, reception],
      ["admin", 4, admin],
      ["client A", 1, clientA],
    ] as const;

    for (const endpoint of allEndpoints) {
      const key = keyOf(endpoint);
      const row = MATRIX[key];
      for (const [name, column, user] of callers) {
        const caller =
          THROWAWAY_FOR.has(key) && (column === 1 || column === 2)
            ? await signedInAs("client")
            : user;
        const { status } = await call(endpoint, {
          as: caller,
          ...requestFor(key),
        });
        check(row[column], status, `${key} as ${name} -> ${status}`);
      }
    }
  });
});
