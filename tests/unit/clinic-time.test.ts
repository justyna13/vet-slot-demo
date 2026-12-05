import { describe, expect, it } from "vitest";

import {
  InvalidLocalDateError,
  InvalidTimeZoneError,
  addLocalDays,
  assertTimeZone,
  isoWeekday,
  localDateOf,
  localDayBounds,
  localTimeToUtc,
  minutesToTimeOfDay,
  parseLocalDate,
  timeOfDayToMinutes,
  wallClockRangesToUtc,
} from "../../server/time/clinic-time";

const WARSAW = "Europe/Warsaw";
const HOUR = 3_600_000;
const utc = (iso: string) => Date.parse(iso);
const hm = (h: number, m = 0) => h * 60 + m;

// Warsaw 2026: CET -> CEST on Sun 29 March, CEST -> CET on Sun 25 October.
const SPRING_FORWARD = "2026-03-29";
const FALL_BACK = "2026-10-25";

describe("parseLocalDate", () => {
  it.each(["2026-01-01", "2028-02-29", "2026-12-31"])("accepts %s", (value) => {
    expect(parseLocalDate(value)).toBe(value);
  });

  it.each([
    "2026-02-30",
    "2027-02-29",
    "2026-13-01",
    "2026-1-1",
    "2026-01-01T00:00",
    "",
    "tomorrow",
  ])("rejects %j", (value) => {
    expect(() => parseLocalDate(value)).toThrow(InvalidLocalDateError);
  });
});

describe("time zone validation", () => {
  it("accepts IANA zones and rejects unknown ones", () => {
    expect(() => assertTimeZone(WARSAW)).not.toThrow();
    expect(() => assertTimeZone("Mars/Olympus")).toThrow(InvalidTimeZoneError);
    expect(() => localTimeToUtc("2026-01-01", 0, "Nope")).toThrow(
      InvalidTimeZoneError,
    );
    expect(() => localDateOf(0, "Nope")).toThrow(InvalidTimeZoneError);
  });
});

describe("isoWeekday / addLocalDays", () => {
  it("returns ISO weekdays (Monday = 1, Sunday = 7)", () => {
    expect(isoWeekday("2026-12-07")).toBe(1);
    expect(isoWeekday("2026-12-12")).toBe(6);
    expect(isoWeekday(SPRING_FORWARD)).toBe(7);
    expect(isoWeekday(FALL_BACK)).toBe(7);
  });

  it("adds calendar days across months, years and DST changes", () => {
    expect(addLocalDays("2026-03-28", 1)).toBe(SPRING_FORWARD);
    expect(addLocalDays(SPRING_FORWARD, 1)).toBe("2026-03-30");
    expect(addLocalDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addLocalDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addLocalDays("2026-11-01", -7)).toBe(FALL_BACK);
  });
});

describe("localTimeToUtc", () => {
  it("uses the winter offset (+01:00)", () => {
    expect(localTimeToUtc("2026-01-15", hm(8), WARSAW)).toBe(
      utc("2026-01-15T07:00:00Z"),
    );
  });

  it("uses the summer offset (+02:00)", () => {
    expect(localTimeToUtc("2026-07-15", hm(8, 30), WARSAW)).toBe(
      utc("2026-07-15T06:30:00Z"),
    );
  });

  it("maps 1440 to midnight at the end of the day", () => {
    expect(localTimeToUtc("2026-01-15", 1440, WARSAW)).toBe(
      utc("2026-01-15T23:00:00Z"),
    );
  });

  it("is independent of the zone used for the date (other zones)", () => {
    expect(localTimeToUtc("2026-07-15", hm(9), "America/New_York")).toBe(
      utc("2026-07-15T13:00:00Z"),
    );
    expect(localTimeToUtc("2026-07-15", hm(9), "UTC")).toBe(
      utc("2026-07-15T09:00:00Z"),
    );
  });

  it.each([-1, 1441, 1.5, Number.NaN])("rejects minutesOfDay %s", (value) => {
    expect(() => localTimeToUtc("2026-01-15", value, WARSAW)).toThrow(
      RangeError,
    );
  });

  describe("spring forward (gap 02:00-03:00 does not exist)", () => {
    it("keeps times before and after the gap exact", () => {
      expect(localTimeToUtc(SPRING_FORWARD, hm(1, 59), WARSAW)).toBe(
        utc("2026-03-29T00:59:00Z"),
      );
      expect(localTimeToUtc(SPRING_FORWARD, hm(3), WARSAW)).toBe(
        utc("2026-03-29T01:00:00Z"),
      );
    });

    it.each([hm(2), hm(2, 30), hm(2, 59)])(
      "moves non-existent %s min to the end of the gap (03:00 local)",
      (minutes) => {
        expect(localTimeToUtc(SPRING_FORWARD, minutes, WARSAW)).toBe(
          utc("2026-03-29T01:00:00Z"),
        );
      },
    );

    it("handles a gap in another zone (New York, 8 March 2026)", () => {
      expect(localTimeToUtc("2026-03-08", hm(2, 30), "America/New_York")).toBe(
        utc("2026-03-08T07:00:00Z"),
      );
    });
  });

  describe("fall back (02:00-03:00 happens twice)", () => {
    it("resolves an ambiguous time to its earlier occurrence", () => {
      expect(localTimeToUtc(FALL_BACK, hm(2, 30), WARSAW)).toBe(
        utc("2026-10-25T00:30:00Z"),
      );
      expect(localTimeToUtc(FALL_BACK, hm(2), WARSAW)).toBe(
        utc("2026-10-25T00:00:00Z"),
      );
    });

    it("keeps times around the repeated hour exact", () => {
      expect(localTimeToUtc(FALL_BACK, hm(1, 59), WARSAW)).toBe(
        utc("2026-10-24T23:59:00Z"),
      );
      expect(localTimeToUtc(FALL_BACK, hm(3), WARSAW)).toBe(
        utc("2026-10-25T02:00:00Z"),
      );
    });
  });
});

describe("localDayBounds", () => {
  it("is 24 h on a normal day", () => {
    const day = localDayBounds("2026-01-15", WARSAW);
    expect(day).toEqual({
      start: utc("2026-01-14T23:00:00Z"),
      end: utc("2026-01-15T23:00:00Z"),
    });
  });

  it("is 23 h on the spring-forward day", () => {
    const day = localDayBounds(SPRING_FORWARD, WARSAW);
    expect(day.end - day.start).toBe(23 * HOUR);
  });

  it("is 25 h on the fall-back day", () => {
    const day = localDayBounds(FALL_BACK, WARSAW);
    expect(day.end - day.start).toBe(25 * HOUR);
  });

  it("is 23.5 h on a 30-minute DST change (Lord Howe, 4 October 2026)", () => {
    const day = localDayBounds("2026-10-04", "Australia/Lord_Howe");
    expect(day.end - day.start).toBe(23.5 * HOUR);
  });
});

describe("localDateOf", () => {
  it("returns the clinic-local date of an instant", () => {
    expect(localDateOf(utc("2026-01-15T22:59:59Z"), WARSAW)).toBe("2026-01-15");
    expect(localDateOf(utc("2026-01-15T23:00:00Z"), WARSAW)).toBe("2026-01-16");
    expect(localDateOf(utc("2026-07-15T21:30:00Z"), WARSAW)).toBe("2026-07-15");
    expect(localDateOf(utc("2026-07-15T22:30:00Z"), WARSAW)).toBe("2026-07-16");
  });

  it("round-trips with localDayBounds on DST days", () => {
    for (const date of [SPRING_FORWARD, FALL_BACK]) {
      const day = localDayBounds(date, WARSAW);
      expect(localDateOf(day.start, WARSAW)).toBe(date);
      expect(localDateOf(day.end - 1, WARSAW)).toBe(date);
      expect(localDateOf(day.end, WARSAW)).toBe(addLocalDays(date, 1));
    }
  });
});

describe("Prisma time-of-day columns", () => {
  it("reads minutes with UTC getters", () => {
    expect(timeOfDayToMinutes(new Date(Date.UTC(1970, 0, 1, 8, 30)))).toBe(
      hm(8, 30),
    );
    expect(timeOfDayToMinutes(new Date(Date.UTC(1970, 0, 1, 0, 0)))).toBe(0);
    expect(timeOfDayToMinutes(new Date(Date.UTC(1970, 0, 1, 23, 59, 59)))).toBe(
      hm(23, 59),
    );
  });

  it("round-trips through minutesToTimeOfDay", () => {
    for (const minutes of [0, hm(8), hm(12, 15), hm(23, 59)]) {
      expect(timeOfDayToMinutes(minutesToTimeOfDay(minutes))).toBe(minutes);
    }
  });
});

describe("wallClockRangesToUtc", () => {
  it("converts a working day with a lunch break", () => {
    expect(
      wallClockRangesToUtc(
        "2026-01-15",
        [
          { startMin: hm(13), endMin: hm(18) },
          { startMin: hm(8), endMin: hm(12) },
        ],
        WARSAW,
      ),
    ).toEqual([
      { start: utc("2026-01-15T07:00:00Z"), end: utc("2026-01-15T11:00:00Z") },
      { start: utc("2026-01-15T12:00:00Z"), end: utc("2026-01-15T17:00:00Z") },
    ]);
  });

  it("merges adjacent ranges without a break", () => {
    expect(
      wallClockRangesToUtc(
        "2026-07-15",
        [
          { startMin: hm(8), endMin: hm(12) },
          { startMin: hm(12), endMin: hm(16) },
        ],
        WARSAW,
      ),
    ).toEqual([
      { start: utc("2026-07-15T06:00:00Z"), end: utc("2026-07-15T14:00:00Z") },
    ]);
  });

  it("keeps the same wall-clock hours on both DST days", () => {
    const hours = [{ startMin: hm(8), endMin: hm(18) }];
    for (const date of [SPRING_FORWARD, FALL_BACK]) {
      const [range] = wallClockRangesToUtc(date, hours, WARSAW);
      expect(range.end - range.start).toBe(10 * HOUR);
      expect(localDateOf(range.start, WARSAW)).toBe(date);
    }
    expect(wallClockRangesToUtc(SPRING_FORWARD, hours, WARSAW)[0].start).toBe(
      utc("2026-03-29T06:00:00Z"),
    );
    expect(wallClockRangesToUtc(FALL_BACK, hours, WARSAW)[0].start).toBe(
      utc("2026-10-25T07:00:00Z"),
    );
  });

  it("shortens a range that starts inside the spring-forward gap", () => {
    const [range] = wallClockRangesToUtc(
      SPRING_FORWARD,
      [{ startMin: hm(1), endMin: hm(4) }],
      WARSAW,
    );
    expect(range.end - range.start).toBe(2 * HOUR);
  });
});
