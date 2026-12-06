/**
 * Error codes of the `/api/v1` contract (plan section 8), as runtime values
 * so the UI and a unit test can check that every code has a message in
 * `errors.*` of each locale. Safe to import from client code.
 */
export const API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "TWO_FACTOR_REQUIRED",
  "REAUTHENTICATION_REQUIRED",
  "NOT_FOUND",
  "SLOT_TAKEN",
  "PET_BUSY",
  "INVALID_TRANSITION",
  "VERSION_CONFLICT",
  "CONFLICTS_PRESENT",
  "CANCELLATION_WINDOW_PASSED",
  "BOOKING_LIMIT_REACHED",
  "EMAIL_ALREADY_REGISTERED",
  "ALREADY_EXISTS",
  "IN_USE",
  "RATE_LIMITED",
] as const;

/** Codes an endpoint can declare in its OpenAPI description. */
export type ErrorCode = (typeof API_ERROR_CODES)[number];

/**
 * Codes the UI can receive besides the declared ones: `INTERNAL` from the
 * server's catch-all, `UNAVAILABLE` when the database is unreachable or
 * timed out (any endpoint, 503 with `Retry-After`), `NETWORK_ERROR` when no
 * response arrived and `UNKNOWN` for a response that is not the JSON error
 * contract.
 */
export const UI_ERROR_CODES = [
  ...API_ERROR_CODES,
  "INTERNAL",
  "UNAVAILABLE",
  "NETWORK_ERROR",
  "UNKNOWN",
] as const;

export type UiErrorCode = (typeof UI_ERROR_CODES)[number];

/**
 * `details.reason` values that refine a generic code (e.g. `FORBIDDEN`) and
 * have their own message, because the user can act on them.
 */
export const API_ERROR_REASONS = [
  "EMAIL_NOT_VERIFIED",
  "PROFILE_INCOMPLETE",
  "DEMO_RESTRICTED",
  "IN_THE_PAST",
  "DOCTOR_NOT_ELIGIBLE",
  "DOCTOR_TIME_OFF",
] as const;

export type ApiErrorReason = (typeof API_ERROR_REASONS)[number];

export function isUiErrorCode(value: unknown): value is UiErrorCode {
  return (UI_ERROR_CODES as readonly unknown[]).includes(value);
}

export function isApiErrorReason(value: unknown): value is ApiErrorReason {
  return (API_ERROR_REASONS as readonly unknown[]).includes(value);
}
