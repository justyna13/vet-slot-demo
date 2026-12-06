import { describe, expect, it } from "vitest";

import {
  exclusionConstraintOf,
  isDatabaseUnavailable,
  mapPostgresError,
} from "../../server/db/errors";

describe("mapPostgresError", () => {
  it("maps SQLSTATE 23P01 to SLOT_TAKEN", () => {
    expect(mapPostgresError({ code: "23P01" })).toMatchObject({
      code: "SLOT_TAKEN",
      status: 409,
    });
  });

  it("finds SQLSTATE nested in Prisma metadata", () => {
    expect(
      mapPostgresError({
        code: "P2010",
        meta: { code: "23P01", database_error: "exclusion constraint" },
      }),
    ).toMatchObject({ code: "SLOT_TAKEN" });
  });

  it("tells the violated exclusion constraint apart", () => {
    const driverError = (name: string) => ({
      code: "P2039",
      meta: {
        driverAdapterError: {
          cause: {
            code: "23P01",
            message: `conflicting key value violates exclusion constraint "${name}"`,
          },
        },
      },
    });

    expect(
      exclusionConstraintOf(driverError("appointments_no_doctor_overlap")),
    ).toBe("doctor");
    expect(
      exclusionConstraintOf(driverError("appointments_no_room_overlap")),
    ).toBe("room");
    expect(
      exclusionConstraintOf(driverError("appointments_no_pet_overlap")),
    ).toBe("pet");
    expect(exclusionConstraintOf({ code: "23P01" })).toBe("unknown");
    expect(exclusionConstraintOf({ code: "23505" })).toBeNull();
    expect(
      mapPostgresError(driverError("appointments_no_pet_overlap")),
    ).toMatchObject({ code: "PET_BUSY", status: 409 });
    expect(
      mapPostgresError(driverError("appointments_no_room_overlap")),
    ).toMatchObject({ code: "SLOT_TAKEN", status: 409 });
  });

  it("leaves unrelated database errors unmapped", () => {
    expect(mapPostgresError({ code: "23505" })).toBeNull();
    expect(mapPostgresError({ code: "P2034" })).toBeNull();
    expect(mapPostgresError(new Error("boom"))).toBeNull();
  });

  it("maps Prisma unique, foreign-key and missing-row errors", () => {
    expect(mapPostgresError({ code: "P2002" })).toMatchObject({
      status: 409,
      code: "ALREADY_EXISTS",
    });
    expect(mapPostgresError({ code: "P2003" })).toMatchObject({
      status: 409,
      code: "IN_USE",
    });
    expect(mapPostgresError({ code: "P2025" })).toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });
});

describe("isDatabaseUnavailable", () => {
  // Shapes observed from Prisma 7 + @prisma/adapter-pg (2026-12-06 probe).
  const unreachableRaw = Object.assign(new Error("Raw query failed."), {
    name: "PrismaClientKnownRequestError",
    code: "P2010",
    meta: {
      driverAdapterError: {
        cause: { kind: "DatabaseNotReachable", host: "127.0.0.1", port: 5999 },
      },
    },
  });
  const unreachableModel = Object.assign(
    new Error("Can't reach database server at db:5432"),
    { name: "PrismaClientKnownRequestError", code: "P1001" },
  );
  const statementTimeout = Object.assign(new Error("Raw query failed."), {
    code: "P2010",
    meta: {
      driverAdapterError: {
        cause: { kind: "postgres", code: "57014", originalCode: "57014" },
      },
    },
  });

  it.each([
    ["an unreachable server (raw query)", unreachableRaw],
    ["an unreachable server (model query)", unreachableModel],
    ["a statement timeout", statementTimeout],
    [
      "a connect timeout",
      new Error("Connection terminated due to connection timeout"),
    ],
    [
      "a pool acquire timeout",
      new Error("timeout exceeded when trying to connect"),
    ],
    ["a query read timeout", new Error("Query read timeout")],
    [
      "a refused socket",
      Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
    ],
    [
      "a Better Auth wrapper",
      Object.assign(new Error("Failed to get session"), {
        name: "APIError",
        cause: unreachableModel,
      }),
    ],
  ])("detects %s", (_, error) => {
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it.each([
    ["an exclusion violation", { code: "23P01" }],
    ["a unique violation", { code: "P2002" }],
    ["a plain bug", new Error("Cannot read properties of undefined")],
    ["a non-error", "boom"],
  ])("ignores %s", (_, error) => {
    expect(isDatabaseUnavailable(error)).toBe(false);
  });
});
