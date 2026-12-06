import { describe, expect, it } from "vitest";

import {
  instantsToRange,
  isWholeDays,
  rangeToInstants,
} from "../../lib/admin-schedule";

const zone = "Europe/Warsaw";

describe("time off ranges in clinic time", () => {
  it("covers whole days across the spring DST change", () => {
    const range = rangeToInstants(
      {
        allDay: true,
        startDate: "2026-03-28",
        startTime: "",
        endDate: "2026-03-29",
        endTime: "",
      },
      zone,
    );
    // 28 March starts at UTC+1, 30 March at UTC+2: 47 hours in total.
    expect(range).toEqual({
      startsAt: "2026-03-27T23:00:00.000Z",
      endsAt: "2026-03-29T22:00:00.000Z",
    });
    expect(isWholeDays(range!.startsAt, range!.endsAt, zone)).toBe(true);
    expect(instantsToRange(range!.startsAt, range!.endsAt, zone)).toMatchObject(
      { allDay: true, startDate: "2026-03-28", endDate: "2026-03-29" },
    );
  });

  it("reads times as clinic wall clock and round-trips them", () => {
    const range = rangeToInstants(
      {
        allDay: false,
        startDate: "2026-10-25",
        startTime: "08:30",
        endDate: "2026-10-25",
        endTime: "12:00",
      },
      zone,
    );
    expect(range).toEqual({
      startsAt: "2026-10-25T07:30:00.000Z",
      endsAt: "2026-10-25T11:00:00.000Z",
    });
    expect(instantsToRange(range!.startsAt, range!.endsAt, zone)).toEqual({
      allDay: false,
      startDate: "2026-10-25",
      startTime: "08:30",
      endDate: "2026-10-25",
      endTime: "12:00",
    });
  });
});
