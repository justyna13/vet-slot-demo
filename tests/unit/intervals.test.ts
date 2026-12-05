import { describe, expect, it } from "vitest";

import {
  containsRange,
  durationMs,
  intersect,
  interval,
  isEmpty,
  normalize,
  overlaps,
  overlapsAny,
  subtract,
  union,
  type Interval,
} from "../../server/availability/intervals";

const i = interval;

describe("overlaps", () => {
  it.each([
    ["disjoint", i(0, 10), i(20, 30), false],
    ["touching (half-open)", i(0, 10), i(10, 20), false],
    ["partial", i(0, 10), i(5, 15), true],
    ["contained", i(0, 30), i(10, 20), true],
    ["identical", i(0, 10), i(0, 10), true],
    ["empty left", i(5, 5), i(0, 10), false],
    ["empty right", i(0, 10), i(5, 5), false],
  ])("%s", (_name, a, b, expected) => {
    expect(overlaps(a, b)).toBe(expected);
    expect(overlaps(b, a)).toBe(expected);
  });
});

describe("isEmpty / durationMs", () => {
  it("treats zero-length and inverted intervals as empty", () => {
    expect(isEmpty(i(5, 5))).toBe(true);
    expect(isEmpty(i(6, 5))).toBe(true);
    expect(isEmpty(i(5, 6))).toBe(false);
    expect(durationMs(i(6, 5))).toBe(0);
    expect(durationMs(i(5, 15))).toBe(10);
  });
});

describe("normalize", () => {
  it.each<[string, Interval[], Interval[]]>([
    ["empty list", [], []],
    ["sorts", [i(20, 30), i(0, 10)], [i(0, 10), i(20, 30)]],
    ["merges overlapping", [i(0, 10), i(5, 15)], [i(0, 15)]],
    ["merges touching", [i(0, 10), i(10, 20)], [i(0, 20)]],
    ["absorbs contained", [i(0, 30), i(10, 20)], [i(0, 30)]],
    ["drops empty and inverted", [i(5, 5), i(9, 3), i(0, 1)], [i(0, 1)]],
    ["merges chains", [i(20, 25), i(0, 10), i(8, 21)], [i(0, 25)]],
  ])("%s", (_name, input, expected) => {
    expect(normalize(input)).toEqual(expected);
  });

  it("does not mutate its input", () => {
    const input = [i(20, 30), i(0, 10)];
    normalize(input);
    expect(input).toEqual([i(20, 30), i(0, 10)]);
  });
});

describe("subtract", () => {
  it.each<[string, Interval[], Interval[], Interval[]]>([
    ["nothing to cut", [i(0, 100)], [], [i(0, 100)]],
    ["cut outside", [i(0, 100)], [i(200, 300)], [i(0, 100)]],
    ["cut touching the end", [i(0, 100)], [i(100, 200)], [i(0, 100)]],
    ["cut in the middle", [i(0, 100)], [i(40, 60)], [i(0, 40), i(60, 100)]],
    ["cut at the start", [i(0, 100)], [i(-10, 30)], [i(30, 100)]],
    ["cut at the end", [i(0, 100)], [i(70, 130)], [i(0, 70)]],
    ["cut covers all", [i(0, 100)], [i(-5, 105)], []],
    ["identical cut", [i(0, 100)], [i(0, 100)], []],
    [
      "several cuts",
      [i(0, 100)],
      [i(60, 70), i(10, 20), i(15, 30)],
      [i(0, 10), i(30, 60), i(70, 100)],
    ],
    [
      "one cut across two bases",
      [i(0, 50), i(60, 100)],
      [i(40, 70)],
      [i(0, 40), i(70, 100)],
    ],
    ["empty base", [], [i(0, 10)], []],
    ["empty cut is ignored", [i(0, 10)], [i(5, 5)], [i(0, 10)]],
  ])("%s", (_name, base, cuts, expected) => {
    expect(subtract(base, cuts)).toEqual(expected);
  });
});

describe("intersect", () => {
  it.each<[string, Interval[], Interval[], Interval[]]>([
    ["disjoint", [i(0, 10)], [i(20, 30)], []],
    ["touching", [i(0, 10)], [i(10, 20)], []],
    ["partial", [i(0, 10)], [i(5, 15)], [i(5, 10)]],
    ["contained", [i(0, 100)], [i(10, 20), i(30, 40)], [i(10, 20), i(30, 40)]],
    [
      "interleaved lists",
      [i(0, 10), i(20, 30), i(40, 50)],
      [i(5, 25), i(45, 60)],
      [i(5, 10), i(20, 25), i(45, 50)],
    ],
    ["one side empty", [], [i(0, 10)], []],
  ])("%s", (_name, a, b, expected) => {
    expect(intersect(a, b)).toEqual(expected);
    expect(intersect(b, a)).toEqual(expected);
  });
});

describe("union", () => {
  it("merges both lists", () => {
    expect(union([i(0, 10)], [i(10, 20), i(30, 40)])).toEqual([
      i(0, 20),
      i(30, 40),
    ]);
  });
});

describe("containsRange", () => {
  const free = [i(0, 40), i(60, 100)];

  it.each([
    ["inside one interval", i(10, 30), true],
    ["exactly one interval", i(0, 40), true],
    ["ending at the interval end", i(20, 40), true],
    ["crossing a gap", i(30, 70), false],
    ["inside the gap", i(45, 55), false],
    ["starting before", i(-5, 10), false],
    ["empty range", i(10, 10), false],
  ])("%s", (_name, range, expected) => {
    expect(containsRange(free, range)).toBe(expected);
  });

  it("accepts a range across touching intervals (they merge)", () => {
    expect(containsRange([i(0, 50), i(50, 100)], i(40, 60))).toBe(true);
  });
});

describe("overlapsAny", () => {
  it("detects overlap with any interval but not touching", () => {
    const busy = [i(0, 10), i(50, 60)];
    expect(overlapsAny(busy, i(55, 70))).toBe(true);
    expect(overlapsAny(busy, i(10, 50))).toBe(false);
    expect(overlapsAny([], i(0, 10))).toBe(false);
  });
});

/**
 * Exhaustive cross-check against a per-unit bitmap over a small range with
 * pseudo-random inputs (deterministic seed).
 */
describe("bitmap cross-check", () => {
  const SIZE = 40;
  const RUNS = 2000;

  function random(seed: number) {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
      return state / 2 ** 31;
    };
  }

  function randomList(next: () => number): Interval[] {
    const count = Math.floor(next() * 5);
    return Array.from({ length: count }, () => {
      const a = Math.floor(next() * (SIZE + 1));
      const b = Math.floor(next() * (SIZE + 1));
      return i(a, b); // may be empty or inverted on purpose
    });
  }

  function toBitmap(values: Interval[]): boolean[] {
    const bits = Array<boolean>(SIZE).fill(false);
    for (const value of values) {
      for (let t = value.start; t < value.end; t += 1) bits[t] = true;
    }
    return bits;
  }

  function fromBitmap(bits: boolean[]): Interval[] {
    const result: Interval[] = [];
    for (let t = 0; t < SIZE; t += 1) {
      if (!bits[t]) continue;
      const last = result.at(-1);
      if (last && last.end === t)
        result[result.length - 1] = i(last.start, t + 1);
      else result.push(i(t, t + 1));
    }
    return result;
  }

  it("normalize, union, subtract and intersect match set semantics", () => {
    const next = random(42);
    for (let run = 0; run < RUNS; run += 1) {
      const a = randomList(next);
      const b = randomList(next);
      const bitsA = toBitmap(a);
      const bitsB = toBitmap(b);

      expect(normalize(a)).toEqual(fromBitmap(bitsA));
      expect(union(a, b)).toEqual(
        fromBitmap(bitsA.map((x, t) => x || bitsB[t])),
      );
      expect(subtract(a, b)).toEqual(
        fromBitmap(bitsA.map((x, t) => x && !bitsB[t])),
      );
      expect(intersect(a, b)).toEqual(
        fromBitmap(bitsA.map((x, t) => x && bitsB[t])),
      );
    }
  });

  it("containsRange and overlapsAny match set semantics", () => {
    const next = random(7);
    for (let run = 0; run < RUNS; run += 1) {
      const list = randomList(next);
      const bits = toBitmap(list);
      const start = Math.floor(next() * SIZE);
      const end = start + 1 + Math.floor(next() * (SIZE - start));
      const covered = bits.slice(start, end);

      expect(containsRange(list, i(start, end))).toBe(covered.every(Boolean));
      expect(overlapsAny(list, i(start, end))).toBe(covered.some(Boolean));
    }
  });
});
