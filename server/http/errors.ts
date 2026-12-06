import { ZodError } from "zod";

import { AuthorizationError } from "../auth/guards";
import { isDatabaseUnavailable, mapPostgresError } from "../db/errors";

export type ApiErrorBody = {
  error: { code: string; message: string; details?: unknown };
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string = code,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class RateLimitedError extends ApiError {
  constructor(public readonly retryAfterSeconds: number) {
    super(429, "RATE_LIMITED", "Too many requests.");
    this.name = "RateLimitedError";
  }
}

/** The database is unreachable or timed out: a temporary outage (NFR-6). */
export class ServiceUnavailableError extends ApiError {
  readonly retryAfterSeconds = 5;

  constructor() {
    super(503, "UNAVAILABLE", "Service temporarily unavailable.");
    this.name = "ServiceUnavailableError";
  }
}

/** Maps any thrown value to the `{ error: { code, message } }` contract. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (error instanceof AuthorizationError) {
    return new ApiError(error.status, error.code);
  }

  if (error instanceof ZodError) {
    return new ApiError(400, "VALIDATION_ERROR", "Invalid request.", {
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
      })),
    });
  }

  const databaseError = mapPostgresError(error);

  if (databaseError) {
    return new ApiError(
      databaseError.status,
      databaseError.code,
      databaseError.message,
    );
  }

  if (isDatabaseUnavailable(error)) {
    return new ServiceUnavailableError();
  }

  return new ApiError(500, "INTERNAL", "Internal server error.");
}

export function errorResponse(error: ApiError, headers = new Headers()) {
  const body: ApiErrorBody = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    },
  };
  if (
    error instanceof RateLimitedError ||
    error instanceof ServiceUnavailableError
  ) {
    headers.set("Retry-After", String(error.retryAfterSeconds));
  }

  return Response.json(body, { status: error.status, headers });
}
