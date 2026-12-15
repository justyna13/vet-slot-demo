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
import type { ErrorCode } from "../../lib/api-errors";
import { getServerEnv } from "../../lib/env";
import { afterResponse } from "../http/after-response";
import { apiHandler } from "../http/api-handler";
import { hasBearerSecret } from "../http/bearer";
import { ApiError } from "../http/errors";
import type { RateLimitRule } from "../http/rate-limit";

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";
/**
 * `secret`: no session; the caller sends `Authorization: Bearer <secret>`
 * with the environment variable named in `secret` (cron, demo reset).
 */
type AuthMode = "public" | "user" | "staff" | "secret";
export type SecretName = "CRON_SECRET" | "DEMO_RESET_SECRET";
type NoSession = "public" | "secret";

/** Error codes of the API contract (plan section 8). */
export type { ErrorCode };

type Context<P, Q, B, A extends AuthMode> = {
  request: Request;
  params: P;
  query: Q;
  body: B;
  ip: string;
  session: A extends NoSession ? AuthSession | null : AuthSession;
  /** The acting user; always `null` on public and secret endpoints. */
  actor: A extends NoSession ? null : Actor;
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
  operationId?: string;
  tag: string;
  auth: A;
  roles?: readonly UserRole[];
  /** For `auth: "secret"`: the environment variable holding the secret. */
  secret?: SecretName;
  /** When it returns false the endpoint answers `404` (e.g. demo mode off). */
  enabled?: () => boolean;
  params?: P;
  query?: Q;
  body?: B;
  /** Success body; also strips fields not in the schema. Omit for 204. */
  response?: z.ZodType;
  status?: 200 | 201;
  /** Domain error codes besides the ones implied by auth and validation. */
  errors?: ErrorCode[];
  rateLimit?: RateLimitRule;
  /**
   * Best-effort work after a successful response (`afterResponse`), e.g.
   * sending the e-mails the handler queued. Must not be needed for
   * correctness: the cron run is the guarantee.
   */
  afterSuccess?: { name: string; run: () => Promise<unknown> };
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
  if (definition.auth === "secret" && !definition.secret) {
    throw new Error(`${definition.path}: auth "secret" needs \`secret\`.`);
  }
  const handle = apiHandler({
    auth: definition.auth === "secret" ? "public" : definition.auth,
    guard: (request) => {
      if (definition.enabled && !definition.enabled()) {
        throw new ApiError(404, "NOT_FOUND");
      }
      if (
        definition.secret &&
        !hasBearerSecret(request, getServerEnv()[definition.secret])
      ) {
        throw new ApiError(401, "UNAUTHENTICATED");
      }
    },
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
        definition.auth !== "public" &&
        definition.auth !== "secret" &&
        context.session
          ? await resolveActor(context.session)
          : null;
      const result = await definition.handler({ ...context, actor } as never);
      if (definition.afterSuccess) {
        afterResponse(
          definition.afterSuccess.name,
          definition.afterSuccess.run,
        );
      }
      return result;
    },
  });
  return {
    definition: definition as unknown as EndpointDefinition,
    handle: handle as Endpoint["handle"],
  };
}
