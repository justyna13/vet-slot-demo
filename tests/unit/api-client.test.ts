import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import { api, ApiClientError } from "../../lib/api-client";
import { API_ERROR_REASONS, UI_ERROR_CODES } from "../../lib/api-errors";
import { validationMessage } from "../../lib/i18n-errors";

describe("error messages", () => {
  // `errors.<CODE>` keys are built at runtime, so `i18n:check` cannot see them.
  it.each([
    ["pl", pl],
    ["en", en],
  ])("%s has a message for every API error code and reason", (_, messages) => {
    const errors = messages.errors as Record<string, string>;
    for (const code of [...UI_ERROR_CODES, ...API_ERROR_REASONS]) {
      expect(errors[code], code).toBeTruthy();
    }
  });
});

function jsonResponse(status: number, body: unknown, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as ApiClientError;
  }
  throw new Error("Expected the call to fail.");
}

describe("api client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends JSON to /api/v1 and parses the body with the schema", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(201, { id: "pet-1", name: "Burek", extra: true }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const pet = await api.post("/pets", {
      body: { name: "Burek" },
      schema: z.object({ id: z.string(), name: z.string() }),
    });

    expect(pet).toEqual({ id: "pet-1", name: "Burek" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/pets");
    expect(init).toMatchObject({
      method: "POST",
      body: JSON.stringify({ name: "Burek" }),
      credentials: "same-origin",
    });
    expect(init.headers["Content-Type"]).toBe("application/json");
  });

  it("adds defined query parameters only", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, []));
    vi.stubGlobal("fetch", fetchMock);

    await api.get("/availability", {
      query: { date: "2026-12-07", doctorId: undefined, limit: 5 },
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/v1/availability?date=2026-12-07&limit=5",
    );
  });

  it("returns undefined for 204", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );
    await expect(api.delete("/pets/pet-1")).resolves.toBeUndefined();
  });

  it("maps the error contract, including the reason", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(403, {
          error: {
            code: "FORBIDDEN",
            message: "E-mail address is not verified.",
            details: { reason: "EMAIL_NOT_VERIFIED" },
          },
        }),
      ),
    );

    const error = await failure(api.post("/appointments", { body: {} }));
    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(error.reason).toBe("EMAIL_NOT_VERIFIED");
  });

  it("ignores a reason without its own message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(409, {
          error: {
            code: "SLOT_TAKEN",
            message: "x",
            details: { reason: "NO_ROOM" },
          },
        }),
      ),
    );
    const error = await failure(api.post("/appointments", { body: {} }));
    expect(error.code).toBe("SLOT_TAKEN");
    expect(error.reason).toBeUndefined();
  });

  it("exposes validation issues and Retry-After", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(400, {
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request.",
              details: {
                issues: [{ path: "name", code: "too_small" }, { bad: 1 }],
              },
            },
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse(
            429,
            { error: { code: "RATE_LIMITED", message: "Too many requests." } },
            { "Retry-After": "30" },
          ),
        ),
    );

    const invalid = await failure(api.post("/pets", { body: {} }));
    expect(invalid.issues).toEqual([{ path: "name", code: "too_small" }]);

    const limited = await failure(api.post("/pets", { body: {} }));
    expect(limited).toMatchObject({
      code: "RATE_LIMITED",
      retryAfterSeconds: 30,
    });
  });

  it("reports unknown bodies, server errors and network failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("<html>", { status: 404 }))
        .mockResolvedValueOnce(new Response("oops", { status: 502 }))
        .mockResolvedValueOnce(new Response("timeout", { status: 504 }))
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    );

    expect((await failure(api.get("/x"))).code).toBe("UNKNOWN");
    expect((await failure(api.get("/x"))).code).toBe("INTERNAL");
    expect((await failure(api.get("/x"))).code).toBe("UNAVAILABLE");
    expect(await failure(api.get("/x"))).toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("rethrows an aborted request as is", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));
    await expect(api.get("/x")).rejects.toBe(abort);
  });
});

describe("validationMessage", () => {
  const t = (key: string, values?: Record<string, string | number>) =>
    values ? `${key}:${JSON.stringify(values)}` : key;

  // The same path as `useZodForm`: Zod calls the `error` map per issue.
  function messagesFor(schema: z.ZodType, input: unknown) {
    const result = schema.safeParse(input, {
      error: (issue) => validationMessage(t, issue),
    });
    if (result.success) throw new Error("Expected invalid input.");
    return result.error.issues.map((issue) => issue.message);
  }

  it("maps Zod issues to validation keys with their limits", () => {
    const schema = z.object({
      name: z.string().min(1),
      note: z.string().min(3).max(5),
      email: z.email(),
      weight: z.number().min(1).max(200),
      species: z.string(),
    });

    expect(
      messagesFor(schema, {
        name: "",
        note: "x",
        email: "nope",
        weight: 0,
      }),
    ).toEqual([
      "required",
      'tooShort:{"min":3}',
      "email",
      'tooSmall:{"min":1}',
      "required",
    ]);
    expect(messagesFor(schema.shape.note, "too long")).toEqual([
      'tooLong:{"max":5}',
    ]);
    expect(messagesFor(schema.shape.weight, 300)).toEqual([
      'tooBig:{"max":200}',
    ]);
    expect(messagesFor(schema.shape.weight, "1")).toEqual(["invalid"]);
  });

  it("falls back to a generic message for codes without details", () => {
    expect(validationMessage(t, { code: "too_small" })).toBe("invalid");
    expect(validationMessage(t, { code: "custom" })).toBe("invalid");
  });
});
