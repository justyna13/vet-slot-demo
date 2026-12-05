import { describe, expect, it } from "vitest";

import {
  exclusionConstraintOf,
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
  });
});
