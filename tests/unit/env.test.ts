import { describe, expect, it } from "vitest";

import { getServerEnv } from "../../lib/env";

describe("getServerEnv", () => {
  it("uses safe defaults when optional configuration is absent", () => {
    expect(getServerEnv({ NODE_ENV: "test" })).toMatchObject({
      NODE_ENV: "test",
      DEMO_MODE: "false",
      NEXT_PUBLIC_DEFAULT_LOCALE: "pl",
    });
  });

  it("rejects malformed URLs and weak auth secrets", () => {
    expect(() =>
      getServerEnv({
        NODE_ENV: "test",
        DATABASE_URL: "not-a-url",
        BETTER_AUTH_SECRET: "too-short",
      }),
    ).toThrow(/DATABASE_URL.*BETTER_AUTH_SECRET/);
  });

  it("requires a strong auth secret outside test environments", () => {
    expect(() => getServerEnv({ NODE_ENV: "production" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });
});
