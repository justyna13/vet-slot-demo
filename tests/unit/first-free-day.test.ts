import { describe, expect, it } from "vitest";

import { firstFreeDayAfter } from "../../components/booking/first-free-day";

const days = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-12"];

describe("firstFreeDayAfter", () => {
  it("waits for earlier days instead of taking a later one that loaded first", () => {
    expect(
      firstFreeDayAfter("2026-12-06", days, [0, undefined, undefined, 19]),
    ).toBeUndefined();
  });

  it("picks the first day with free times once the days before it are known", () => {
    expect(firstFreeDayAfter("2026-12-06", days, [0, 39, undefined, 19])).toBe(
      "2026-12-07",
    );
    expect(firstFreeDayAfter("2026-12-06", days, [0, 0, 0, 19])).toBe(
      "2026-12-12",
    );
  });

  it("ignores the selected day and earlier ones, and gives up when all are full", () => {
    expect(firstFreeDayAfter("2026-12-07", days, [5, 9, 0, 0])).toBeUndefined();
  });
});
