import { describe, expect, it } from "vitest";

import { requestIdFrom, serializeError } from "../../server/logger";

describe("serializeError", () => {
  it("keeps only codes for Prisma errors, whose messages quote arguments", () => {
    const prismaError = Object.assign(
      new Error(
        'Invalid `prisma.user.findFirst()`: { email: "ala@example.com" }',
      ),
      {
        name: "PrismaClientKnownRequestError",
        code: "P2010",
        meta: {
          driverAdapterError: { cause: { kind: "postgres", code: "57014" } },
        },
      },
    );
    const wrapped = Object.assign(new Error("Failed to get session"), {
      name: "APIError",
      cause: prismaError,
    });

    const serialized = serializeError(wrapped);
    expect(serialized).toMatchObject({
      type: "APIError",
      message: "Failed to get session",
      cause: {
        type: "PrismaClientKnownRequestError",
        code: "P2010",
        kind: "postgres",
        sqlState: "57014",
      },
    });
    expect(JSON.stringify(serialized)).not.toContain("ala@example.com");
  });

  it("keeps message and stack for other errors and passes non-errors through", () => {
    expect(serializeError(new TypeError("boom"))).toMatchObject({
      type: "TypeError",
      message: "boom",
      stack: expect.stringContaining("boom"),
    });
    expect(serializeError("text")).toBe("text");
  });
});

describe("requestIdFrom", () => {
  it("accepts a plain incoming token", () => {
    expect(requestIdFrom(new Headers({ "x-request-id": "edge-123_ab" }))).toBe(
      "edge-123_ab",
    );
  });

  it("replaces a missing or unsafe value with a UUID", () => {
    const uuid = /^[0-9a-f-]{36}$/;
    for (const value of [undefined, "a b", "x;y=1", "../etc", "x".repeat(65)]) {
      const headers = new Headers(value ? { "x-request-id": value } : {});
      expect(requestIdFrom(headers)).toMatch(uuid);
    }
  });
});
