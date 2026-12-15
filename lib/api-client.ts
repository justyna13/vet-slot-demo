import type { z } from "zod";

import {
  isApiErrorReason,
  isUiErrorCode,
  type ApiErrorReason,
  type UiErrorCode,
} from "./api-errors";

/** One field problem from a `400 VALIDATION_ERROR` response. */
export type ApiValidationIssue = { path: string; code: string };

/**
 * A failed `/api/v1` call, normalised from the `{ error: { code, message,
 * details } }` contract. Network failures and malformed responses are
 * reported with the codes `NETWORK_ERROR` and `UNKNOWN`.
 */
export class ApiClientError extends Error {
  constructor(
    /** HTTP status; `0` when no response arrived. */
    public readonly status: number,
    public readonly code: UiErrorCode,
    message: string,
    public readonly details?: unknown,
    /** Seconds from `Retry-After` on `429 RATE_LIMITED`. */
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiClientError";
  }

  /** `details.reason` when it refines the code with its own message. */
  get reason(): ApiErrorReason | undefined {
    const reason = (this.details as { reason?: unknown } | undefined)?.reason;
    return isApiErrorReason(reason) ? reason : undefined;
  }

  get issues(): ApiValidationIssue[] {
    const issues = (this.details as { issues?: unknown } | undefined)?.issues;
    return Array.isArray(issues)
      ? issues.filter(
          (issue): issue is ApiValidationIssue =>
            typeof issue?.path === "string" && typeof issue?.code === "string",
        )
      : [];
  }
}

type RequestOptions<T> = {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  /** Parses a success body; use the endpoint's response schema. */
  schema?: z.ZodType<T>;
};

type Method = "GET" | "POST" | "PATCH" | "DELETE";

function buildUrl(path: string, query: RequestOptions<unknown>["query"]) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, String(value));
  }
  const search = params.toString();
  return `/api/v1${path}${search ? `?${search}` : ""}`;
}

export async function toClientError(
  response: Response,
): Promise<ApiClientError> {
  const retryAfter = Number(response.headers.get("Retry-After"));
  const retryAfterSeconds = Number.isFinite(retryAfter)
    ? retryAfter
    : undefined;
  let body: unknown;

  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  const error = (body as { error?: Record<string, unknown> } | undefined)
    ?.error;

  if (error && isUiErrorCode(error.code)) {
    return new ApiClientError(
      response.status,
      error.code,
      typeof error.message === "string" ? error.message : error.code,
      error.details,
      retryAfterSeconds,
    );
  }

  // 503/504 without the contract: the platform gave up (e.g. a timeout).
  const fallback =
    response.status === 503 || response.status === 504
      ? "UNAVAILABLE"
      : response.status >= 500
        ? "INTERNAL"
        : "UNKNOWN";
  return new ApiClientError(
    response.status,
    fallback,
    `Unexpected response (${response.status}).`,
    undefined,
    retryAfterSeconds,
  );
}

async function request<T>(
  method: Method,
  path: `/${string}`,
  options: RequestOptions<T> = {},
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers:
        options.body === undefined
          ? { Accept: "application/json" }
          : { Accept: "application/json", "Content-Type": "application/json" },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiClientError(0, "NETWORK_ERROR", "Network request failed.");
  }

  if (!response.ok) {
    throw await toClientError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const data: unknown = await response.json();
  return options.schema ? options.schema.parse(data) : (data as T);
}

/**
 * Typed client for `/api/v1`, used by Client Components for writes and live
 * data (ADR-018). Server Components read through `server/` services instead.
 */
export const api = {
  get: <T>(path: `/${string}`, options?: Omit<RequestOptions<T>, "body">) =>
    request<T>("GET", path, options),
  post: <T>(path: `/${string}`, options?: RequestOptions<T>) =>
    request<T>("POST", path, options),
  patch: <T>(path: `/${string}`, options?: RequestOptions<T>) =>
    request<T>("PATCH", path, options),
  delete: <T>(path: `/${string}`, options?: RequestOptions<T>) =>
    request<T>("DELETE", path, options),
};
