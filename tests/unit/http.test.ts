import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AuthorizationError } from "../../server/auth/guards";
import {
  ApiError,
  errorResponse,
  RateLimitedError,
  ServiceUnavailableError,
  toApiError,
} from "../../server/http/errors";
import { isSameOriginRequest } from "../../server/http/request";

const origins = ["http://localhost:3000"];

function request(method: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/v1/x", { method, headers });
}

describe("isSameOriginRequest", () => {
  it("allows safe methods from anywhere", () => {
    expect(
      isSameOriginRequest(
        request("GET", { origin: "https://evil.test" }),
        origins,
      ),
    ).toBe(true);
  });

  it("rejects cross-origin state-changing requests", () => {
    expect(
      isSameOriginRequest(
        request("POST", { origin: "https://evil.test" }),
        origins,
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        request("PATCH", { "sec-fetch-site": "cross-site" }),
        origins,
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        request("DELETE", { "sec-fetch-site": "same-site" }),
        origins,
      ),
    ).toBe(false);
  });

  it("allows same-origin and non-browser requests", () => {
    expect(
      isSameOriginRequest(
        request("POST", {
          origin: "http://localhost:3000",
          "sec-fetch-site": "same-origin",
        }),
        origins,
      ),
    ).toBe(true);
    expect(isSameOriginRequest(request("POST"), origins)).toBe(true);
  });
});

describe("toApiError", () => {
  it("maps known errors to the API contract", () => {
    expect(
      toApiError(new AuthorizationError(401, "UNAUTHENTICATED")),
    ).toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });

    const zodError = z.object({ role: z.string() }).safeParse({}).error;
    expect(toApiError(zodError)).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
    });
    expect(toApiError({ code: "23P01" })).toMatchObject({
      status: 409,
      code: "SLOT_TAKEN",
    });
    expect(toApiError(new Error("boom"))).toMatchObject({
      status: 500,
      code: "INTERNAL",
    });
  });

  it("never leaks internal error messages", async () => {
    const response = errorResponse(toApiError(new Error("secret detail")));
    expect(await response.json()).toEqual({
      error: { code: "INTERNAL", message: "Internal server error." },
    });
  });

  it("sets Retry-After for rate limited responses", async () => {
    const response = errorResponse(new RateLimitedError(42));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect((await response.json()).error.code).toBe("RATE_LIMITED");
  });

  it("maps an unreachable database to 503 UNAVAILABLE with Retry-After", async () => {
    const error = Object.assign(new Error("Can't reach database server"), {
      code: "P1001",
    });
    const apiError = toApiError(error);
    expect(apiError).toBeInstanceOf(ServiceUnavailableError);
    const response = errorResponse(
      apiError,
      new Headers({ "x-request-id": "abc" }),
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(response.headers.get("x-request-id")).toBe("abc");
    expect((await response.json()).error.code).toBe("UNAVAILABLE");
  });

  it("keeps ApiError details", async () => {
    const response = errorResponse(new ApiError(404, "NOT_FOUND"));
    expect(response.status).toBe(404);
  });
});
