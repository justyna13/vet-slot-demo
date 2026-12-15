/**
 * OpenAPI 3.1 document generated from the endpoint registry and the same
 * Zod schemas that validate requests and filter responses.
 */
import { z } from "zod";

import type { Endpoint, ErrorCode, SecretName } from "./endpoint";

type JsonSchema = Record<string, unknown>;

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  TWO_FACTOR_REQUIRED: 403,
  REAUTHENTICATION_REQUIRED: 403,
  NOT_FOUND: 404,
  SLOT_TAKEN: 409,
  PET_BUSY: 409,
  INVALID_TRANSITION: 409,
  VERSION_CONFLICT: 409,
  CONFLICTS_PRESENT: 409,
  CANCELLATION_WINDOW_PASSED: 409,
  BOOKING_LIMIT_REACHED: 409,
  EMAIL_ALREADY_REGISTERED: 409,
  ALREADY_EXISTS: 409,
  IN_USE: 409,
  RATE_LIMITED: 429,
};

const SECURITY_SCHEME: Record<SecretName, string> = {
  CRON_SECRET: "cronSecret",
  DEMO_RESET_SECRET: "demoResetSecret",
};

function schemaOf(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const json = z.toJSONSchema(schema, {
    io,
    unrepresentable: "any",
    // Dates travel as ISO 8601 strings in JSON.
    override: (ctx) => {
      if (ctx.zodSchema._zod.def.type === "date") {
        ctx.jsonSchema.type = "string";
        ctx.jsonSchema.format = "date-time";
      }
    },
  }) as JsonSchema;
  delete json.$schema;
  return json;
}

function parametersOf(
  schema: z.ZodType | undefined,
  location: "path" | "query",
) {
  if (!schema) return [];
  const json = schemaOf(schema, "input");
  const properties = (json.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((json.required ?? []) as string[]);
  return Object.entries(properties).map(([name, property]) => ({
    name,
    in: location,
    required: location === "path" || required.has(name),
    schema: property,
    ...(property.description
      ? { description: property.description as string }
      : {}),
  }));
}

/** Codes an endpoint can return: implied by its setup plus its own list. */
export function errorCodesOf(endpoint: Endpoint): ErrorCode[] {
  const d = endpoint.definition;
  const codes = new Set<ErrorCode>(d.errors ?? []);
  if (d.params || d.query || d.body) codes.add("VALIDATION_ERROR");
  if (d.auth !== "public") codes.add("UNAUTHENTICATED");
  if (d.enabled) codes.add("NOT_FOUND");
  if (d.auth === "staff") codes.add("TWO_FACTOR_REQUIRED");
  if (d.auth === "staff" || d.roles) codes.add("FORBIDDEN");
  if (d.rateLimit) codes.add("RATE_LIMITED");
  return [...codes];
}

export function buildOpenApiDocument(endpoints: readonly Endpoint[]) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const endpoint of endpoints) {
    const d = endpoint.definition;
    const byStatus = new Map<number, ErrorCode[]>();
    for (const code of errorCodesOf(endpoint)) {
      const status = STATUS_BY_CODE[code];
      byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
    }

    const success = d.response
      ? {
          [String(d.status ?? 200)]: {
            description: "Success",
            content: {
              "application/json": { schema: schemaOf(d.response, "output") },
            },
          },
        }
      : { "204": { description: "No content" } };

    const errors = Object.fromEntries(
      [...byStatus].map(([status, codes]) => [
        String(status),
        {
          description: codes.join(" | "),
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
      ]),
    );

    paths[`/api/v1${d.path}`] ??= {};
    paths[`/api/v1${d.path}`][d.method.toLowerCase()] = {
      summary: d.summary,
      ...(d.operationId ? { operationId: d.operationId } : {}),
      tags: [d.tag],
      ...(d.auth === "public" ? { security: [] } : {}),
      ...(d.secret ? { security: [{ [SECURITY_SCHEME[d.secret]]: [] }] } : {}),
      ...(d.roles || d.auth === "staff"
        ? {
            "x-roles": d.roles ?? ["reception", "admin"],
            ...(d.auth === "staff" ? { "x-two-factor": true } : {}),
          }
        : {}),
      parameters: [
        ...parametersOf(d.params, "path"),
        ...parametersOf(d.query, "query"),
      ],
      ...(d.body
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": { schema: schemaOf(d.body, "input") },
              },
            },
          }
        : {}),
      responses: {
        ...success,
        ...errors,
        "500": {
          description: "INTERNAL",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
        "503": {
          description:
            "UNAVAILABLE: the database is unreachable or timed out; retry after `Retry-After` seconds",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "VetSlot API",
      version: "1.0.0",
      description:
        "Veterinary clinic booking API. Authentication is a Better Auth session cookie (`/api/auth/*`). Instants are ISO 8601 UTC; calendar dates are clinic-local `YYYY-MM-DD`.",
    },
    servers: [{ url: "/" }],
    security: [{ session: [] }],
    components: {
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
        },
        cronSecret: {
          type: "http",
          scheme: "bearer",
          description: "The `CRON_SECRET` environment variable.",
        },
        demoResetSecret: {
          type: "http",
          scheme: "bearer",
          description: "The `DEMO_RESET_SECRET` environment variable.",
        },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                details: {},
              },
            },
          },
        },
      },
    },
    paths,
  };
}
