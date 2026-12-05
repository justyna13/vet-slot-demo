/**
 * One definition per `/api/v1` endpoint: the same object builds the Route
 * Handler (through `apiHandler`) and the OpenAPI document, so a route
 * cannot exist without its documentation (checked by a test that compares
 * `app/api/v1/**\/route.ts` with the registry).
 */
import type { z } from "zod";

import type { Actor } from "../auth/actor";
import type { UserRole } from "../auth/guards";
import { resolveActor } from "../auth/resolve-actor";
import type { AuthSession } from "../auth/session";
import { apiHandler } from "../http/api-handler";
import type { RateLimitRule } from "../http/rate-limit";

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";
type AuthMode = "public" | "user" | "staff";

/** Error codes of the API contract (plan section 8). */
export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "TWO_FACTOR_REQUIRED"
  | "REAUTHENTICATION_REQUIRED"
  | "NOT_FOUND"
  | "SLOT_TAKEN"
  | "PET_BUSY"
  | "INVALID_TRANSITION"
  | "VERSION_CONFLICT"
  | "CONFLICTS_PRESENT"
  | "CANCELLATION_WINDOW_PASSED"
  | "BOOKING_LIMIT_REACHED"
  | "EMAIL_ALREADY_REGISTERED"
  | "ALREADY_EXISTS"
  | "IN_USE"
  | "RATE_LIMITED";

type Context<P, Q, B, A extends AuthMode> = {
  request: Request;
  params: P;
  query: Q;
  body: B;
  ip: string;
  session: A extends "public" ? AuthSession | null : AuthSession;
  /** The acting user; always `null` on public endpoints. */
  actor: A extends "public" ? null : Actor;
};

export type EndpointDefinition<
  P extends z.ZodType = z.ZodType,
  Q extends z.ZodType = z.ZodType,
  B extends z.ZodType = z.ZodType,
  A extends AuthMode = AuthMode,
> = {
  method: HttpMethod;
  /** Path below `/api/v1`, OpenAPI style: `/pets/{id}`. */
  path: string;
  summary: string;
  tag: string;
  auth: A;
  roles?: readonly UserRole[];
  params?: P;
  query?: Q;
  body?: B;
  /** Success body; also strips fields not in the schema. Omit for 204. */
  response?: z.ZodType;
  status?: 200 | 201;
  /** Domain error codes besides the ones implied by auth and validation. */
  errors?: ErrorCode[];
  rateLimit?: RateLimitRule;
  handler: (
    context: Context<z.output<P>, z.output<Q>, z.output<B>, A>,
  ) => Promise<unknown>;
};

export type Endpoint = {
  definition: EndpointDefinition;
  handle: (
    request: Request,
    context?: { params: Promise<Record<string, string | string[]>> },
  ) => Promise<Response>;
};

export function endpoint<
  P extends z.ZodType = z.ZodUnknown,
  Q extends z.ZodType = z.ZodUnknown,
  B extends z.ZodType = z.ZodUnknown,
  A extends AuthMode = AuthMode,
>(definition: EndpointDefinition<P, Q, B, A>): Endpoint {
  const handle = apiHandler({
    auth: definition.auth,
    roles: definition.roles ? [...definition.roles] : undefined,
    params: definition.params,
    query: definition.query,
    body: definition.body,
    rateLimit: definition.rateLimit,
    response: definition.response,
    status: definition.status,
    handler: async (context) => {
      // Public endpoints never need the actor (and must not fail on it).
      const actor =
        definition.auth !== "public" && context.session
          ? await resolveActor(context.session)
          : null;
      return definition.handler({ ...context, actor } as never);
    },
  });
  return {
    definition: definition as unknown as EndpointDefinition,
    handle: handle as Endpoint["handle"],
  };
}
