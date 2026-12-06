import type { z } from "zod";

import { getServerEnv } from "../../lib/env";
import {
  requireRole,
  requireStaff,
  requireUser,
  type UserRole,
} from "../auth/guards";
import { getSession, type AuthSession } from "../auth/session";
import { createRequestLogger, requestIdFrom } from "../logger";
import { ApiError, errorResponse, toApiError } from "./errors";
import { consumeRateLimit, type RateLimitRule } from "./rate-limit";
import { getClientIp, isSameOriginRequest } from "./request";

type AuthMode = "public" | "user" | "staff";

type HandlerContext<TParams, TBody, TQuery, TAuth extends AuthMode> = {
  request: Request;
  params: TParams;
  body: TBody;
  query: TQuery;
  session: TAuth extends "public" ? AuthSession | null : AuthSession;
  ip: string;
};

type ApiHandlerOptions<
  TParams extends z.ZodType,
  TBody extends z.ZodType,
  TQuery extends z.ZodType,
  TAuth extends AuthMode,
> = {
  /** `staff` also enforces two-factor for the session. */
  auth: TAuth;
  roles?: UserRole[];
  params?: TParams;
  body?: TBody;
  query?: TQuery;
  /**
   * Runs first, before the session, rate limit and validation; throw to
   * reject (used by the bearer-secret internal endpoints).
   */
  guard?: (request: Request) => void;
  /** Applied per user when signed in, otherwise per IP. */
  rateLimit?: RateLimitRule;
  /**
   * Response schema. The handler's result is parsed with it, so fields that
   * are not in the schema (e.g. staff-only fields for a client) are stripped.
   */
  response?: z.ZodType;
  /** Success status for non-Response results (default 200; 204 when undefined). */
  status?: 200 | 201;
  handler: (
    context: HandlerContext<
      z.output<TParams>,
      z.output<TBody>,
      z.output<TQuery>,
      TAuth
    >,
  ) => Promise<Response | unknown>;
};

type RouteContext = { params: Promise<Record<string, string | string[]>> };

function getTrustedOrigins() {
  const { BETTER_AUTH_URL } = getServerEnv();
  return [new URL(BETTER_AUTH_URL ?? "http://localhost:3000").origin];
}

async function readJson(request: Request) {
  const text = await request.text();

  if (!text) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Request body must be JSON.");
  }
}

const REQUEST_ID_HEADER = "x-request-id";

/**
 * Adds the request id to a handler's own Response. Some have immutable
 * headers (`Response.redirect()`), so those are copied into a new one.
 */
function withRequestId(response: Response, requestId: string) {
  try {
    response.headers.set(REQUEST_ID_HEADER, requestId);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set(REQUEST_ID_HEADER, requestId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

/**
 * Single wrapper for every `/api/v1` Route Handler (plan section 8):
 * origin check -> authenticate -> authorize -> rate limit -> validate ->
 * call handler -> map errors to the JSON error contract. Every response
 * carries `x-request-id`, which server error logs include (NFR-8).
 */
export function apiHandler<
  TParams extends z.ZodType = z.ZodUnknown,
  TBody extends z.ZodType = z.ZodUnknown,
  TQuery extends z.ZodType = z.ZodUnknown,
  TAuth extends AuthMode = AuthMode,
>(options: ApiHandlerOptions<TParams, TBody, TQuery, TAuth>) {
  return async (request: Request, routeContext?: RouteContext) => {
    const requestId = requestIdFrom(request.headers);
    try {
      options.guard?.(request);

      if (!isSameOriginRequest(request, getTrustedOrigins())) {
        throw new ApiError(403, "FORBIDDEN", "Cross-origin request rejected.");
      }

      const rawSession = await getSession(request.headers);
      let session: AuthSession | null = rawSession;

      if (options.auth === "staff") {
        session = requireStaff(
          rawSession,
          options.roles ?? ["reception", "admin"],
        );
      } else if (options.auth === "user") {
        session = options.roles
          ? requireRole(rawSession, ...options.roles)
          : requireUser(rawSession);
      }

      const ip = getClientIp(request);

      if (options.rateLimit) {
        await consumeRateLimit(
          options.rateLimit,
          session ? `user:${session.user.id}` : `ip:${ip}`,
        );
      }

      const url = new URL(request.url);
      const params = options.params
        ? options.params.parse(await routeContext?.params)
        : await routeContext?.params;
      const query = options.query
        ? options.query.parse(Object.fromEntries(url.searchParams))
        : undefined;
      const body = options.body
        ? options.body.parse(await readJson(request))
        : undefined;

      const result = await options.handler({
        request,
        params,
        body,
        query,
        session: session as HandlerContext<
          unknown,
          unknown,
          unknown,
          TAuth
        >["session"],
        ip,
      } as HandlerContext<
        z.output<TParams>,
        z.output<TBody>,
        z.output<TQuery>,
        TAuth
      >);

      if (result instanceof Response) {
        return withRequestId(result, requestId);
      }

      if (result === undefined) {
        return new Response(null, {
          status: 204,
          headers: { [REQUEST_ID_HEADER]: requestId },
        });
      }

      let payload: unknown = result;
      if (options.response) {
        const parsed = await options.response.safeParseAsync(result);
        if (!parsed.success) {
          // A server bug, not a client error: never report it as 400.
          throw new Error("Response does not match its schema.", {
            cause: parsed.error,
          });
        }
        payload = parsed.data;
      }
      return Response.json(payload, {
        status: options.status ?? 200,
        headers: { [REQUEST_ID_HEADER]: requestId },
      });
    } catch (error) {
      const apiError = toApiError(error);

      if (apiError.status >= 500) {
        const log = createRequestLogger(requestId);
        const context = {
          err: error,
          method: request.method,
          path: new URL(request.url).pathname,
        };
        // An outage is not a bug: a warning, not an error.
        if (apiError.status === 503) log.warn(context, "Database unavailable");
        else log.error(context, "API handler failed");
      }

      return errorResponse(
        apiError,
        new Headers({ [REQUEST_ID_HEADER]: requestId }),
      );
    }
  };
}
