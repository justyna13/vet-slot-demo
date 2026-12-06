import { describe, expect, it } from "vitest";

import {
  clinicInstant,
  clinicMinutes,
  placeInLanes,
  snapStart,
} from "@/components/staff/calendar-layout";

describe("placeInLanes", () => {
  it("puts overlapping visits side by side and keeps separate ones full width", () => {
    const placed = placeInLanes([
      { id: "a", start: 600, end: 630 },
      { id: "b", start: 615, end: 645 },
      { id: "c", start: 700, end: 730 },
    ]);
    const byId = Object.fromEntries(placed.map((item) => [item.id, item]));
    expect(byId.a).toMatchObject({ lane: 0, lanes: 2 });
    expect(byId.b).toMatchObject({ lane: 1, lanes: 2 });
    expect(byId.c).toMatchObject({ lane: 0, lanes: 1 });
  });

  it("reuses a lane once it is free", () => {
    const placed = placeInLanes([
      { id: "a", start: 600, end: 660 },
      { id: "b", start: 600, end: 615 },
      { id: "c", start: 615, end: 630 },
    ]);
    expect(placed.find((item) => item.id === "c")).toMatchObject({
      lane: 1,
      lanes: 2,
    });
  });
});

describe("snapStart", () => {
  const base = { duration: 30, step: 15, min: 480, max: 1080 };

  it("rounds the offset to the slot grid", () => {
    expect(snapStart({ ...base, start: 600, deltaMinutes: 7 })).toBe(600);
    expect(snapStart({ ...base, start: 600, deltaMinutes: 8 })).toBe(615);
    expect(snapStart({ ...base, start: 600, deltaMinutes: -40 })).toBe(555);
  });

  it("keeps the whole visit inside the grid", () => {
    expect(snapStart({ ...base, start: 500, deltaMinutes: -200 })).toBe(480);
    expect(snapStart({ ...base, start: 1000, deltaMinutes: 200 })).toBe(1050);
  });
});

describe("clinicInstant", () => {
  it("is the inverse of clinicMinutes, also on DST days", () => {
    for (const date of ["2026-03-29", "2026-06-15", "2026-10-25"]) {
      expect(clinicMinutes(clinicInstant(date, 600))).toBe(600);
    }
    expect(clinicInstant("2026-06-15", 600)).toBe("2026-06-15T08:00:00.000Z");
    expect(clinicInstant("2026-12-07", 600)).toBe("2026-12-07T09:00:00.000Z");
  });
});
