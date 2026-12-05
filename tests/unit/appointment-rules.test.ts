import { describe, expect, it } from "vitest";

import {
  assertBelowBookingLimit,
  assertClientMayBook,
  assertClientMayChange,
  assertTransition,
  slotCheckError,
  type Actor,
} from "../../server/appointments/rules";
import {
  dayBeforeSendAt,
  vaccinationSendAt,
} from "../../server/reminders/schedule";

const client: Actor = { userId: "u1", role: "client", clientId: "c1" };
const reception: Actor = { userId: "u2", role: "reception" };
const admin: Actor = { userId: "u3", role: "admin" };

const startsAt = new Date("2030-02-04T09:00:00Z");
const before = new Date(startsAt.getTime() - 60_000);
const after = new Date(startsAt.getTime() + 60_000);

function transition(
  from: string,
  to: "completed" | "no_show" | "cancelled",
  actor: Actor,
  now: Date,
) {
  try {
    assertTransition(from as never, to, { actor, startsAt, now });
    return "ok";
  } catch (error) {
    const { code, details } = error as {
      code: string;
      details: { reason: string };
    };
    return `${code}:${details.reason}`;
  }
}

describe("status state machine (plan 7.4)", () => {
  it.each([
    // from, to, actor, now, expected
    ["confirmed", "completed", reception, startsAt, "ok"],
    ["confirmed", "completed", admin, after, "ok"],
    [
      "confirmed",
      "completed",
      reception,
      before,
      "INVALID_TRANSITION:NOT_STARTED",
    ],
    ["confirmed", "no_show", reception, after, "ok"],
    [
      "confirmed",
      "no_show",
      reception,
      startsAt,
      "INVALID_TRANSITION:NOT_STARTED",
    ],
    ["confirmed", "completed", client, after, "INVALID_TRANSITION:STAFF_ONLY"],
    ["confirmed", "no_show", client, after, "INVALID_TRANSITION:STAFF_ONLY"],
    ["confirmed", "cancelled", client, before, "ok"],
    ["confirmed", "cancelled", reception, after, "ok"],
  ] as const)("%s -> %s by %o at %s: %s", (from, to, actor, now, expected) => {
    expect(transition(from, to, actor, now)).toBe(expected);
  });

  it.each(["completed", "cancelled", "no_show"])("%s is terminal", (from) => {
    for (const to of ["completed", "no_show", "cancelled"] as const) {
      expect(transition(from, to, admin, after)).toBe(
        "INVALID_TRANSITION:TERMINAL_STATUS",
      );
    }
  });
});

describe("client change window (plan 7.5)", () => {
  const windowH = 24;

  it("allows changes exactly at the window and earlier", () => {
    const now = new Date(startsAt.getTime() - 24 * 3_600_000);
    expect(() => assertClientMayChange(startsAt, now, windowH)).not.toThrow();
  });

  it("rejects changes inside the window", () => {
    const now = new Date(startsAt.getTime() - 24 * 3_600_000 + 1);
    expect(() => assertClientMayChange(startsAt, now, windowH)).toThrow(
      expect.objectContaining({
        status: 409,
        code: "CANCELLATION_WINDOW_PASSED",
      }),
    );
  });
});

describe("self-service booking preconditions (plan 7.3)", () => {
  const complete = {
    emailVerified: true,
    firstName: "Anna",
    lastName: "Kowalska",
    phone: "+48500100200",
  };

  it("accepts a verified client with a complete profile", () => {
    expect(() => assertClientMayBook(complete)).not.toThrow();
  });

  it("rejects an unverified e-mail", () => {
    expect(() =>
      assertClientMayBook({ ...complete, emailVerified: false }),
    ).toThrow(
      expect.objectContaining({
        status: 403,
        code: "FORBIDDEN",
        details: { reason: "EMAIL_NOT_VERIFIED" },
      }),
    );
  });

  it.each([{ firstName: null }, { lastName: "  " }, { phone: null }])(
    "rejects an incomplete profile %o",
    (missing) => {
      expect(() => assertClientMayBook({ ...complete, ...missing })).toThrow(
        expect.objectContaining({ details: { reason: "PROFILE_INCOMPLETE" } }),
      );
    },
  );

  it("enforces the active visit limit", () => {
    expect(() => assertBelowBookingLimit(4, 5)).not.toThrow();
    expect(() => assertBelowBookingLimit(5, 5)).toThrow(
      expect.objectContaining({ status: 409, code: "BOOKING_LIMIT_REACHED" }),
    );
  });
});

describe("slotCheckError", () => {
  it.each([
    ["OFF_GRID", 400, "VALIDATION_ERROR"],
    ["OUTSIDE_WINDOW", 400, "VALIDATION_ERROR"],
    ["PET_BUSY", 409, "PET_BUSY"],
    ["DOCTOR_UNAVAILABLE", 409, "SLOT_TAKEN"],
    ["NO_ROOM", 409, "SLOT_TAKEN"],
  ] as const)("maps %s to %i %s", (reason, status, code) => {
    expect(slotCheckError({ ok: false, reason })).toMatchObject({
      status,
      code,
    });
  });
});

describe("reminder scheduling (plan 7.7)", () => {
  const zone = "Europe/Warsaw";

  it("sends the day-before reminder at 18:00 clinic time", () => {
    // Visit Tue 2030-02-05 09:00 local -> Mon 18:00 local = 17:00Z.
    expect(
      new Date(dayBeforeSendAt(Date.parse("2030-02-05T08:00:00Z"), zone)),
    ).toEqual(new Date("2030-02-04T17:00:00Z"));
  });

  it("uses the local date of the visit, not the UTC date", () => {
    // 00:30 local on 6 Feb is still 5 Feb in UTC.
    expect(
      new Date(dayBeforeSendAt(Date.parse("2030-02-05T23:30:00Z"), zone)),
    ).toEqual(new Date("2030-02-05T17:00:00Z"));
  });

  it("follows the clock across the DST change", () => {
    // Visit Mon 1 April 2030 (CEST); the day before is the spring-forward
    // Sunday 31 March, and 18:00 that day is already CEST (16:00Z).
    expect(
      new Date(dayBeforeSendAt(Date.parse("2030-04-01T07:00:00Z"), zone)),
    ).toEqual(new Date("2030-03-31T16:00:00Z"));
  });

  it("sends the vaccination reminder 7 days before at 09:00", () => {
    expect(new Date(vaccinationSendAt("2030-04-03", zone))).toEqual(
      new Date("2030-03-27T08:00:00Z"),
    );
  });
});
