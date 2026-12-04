import { describe, expect, it } from "vitest";

import { mapPostgresError } from "../../server/db/errors";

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

  it("leaves unrelated database errors unmapped", () => {
    expect(mapPostgresError({ code: "23505" })).toBeNull();
  });
});
