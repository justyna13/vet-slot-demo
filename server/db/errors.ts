export class SlotTakenError extends Error {
  readonly code = "SLOT_TAKEN";
  readonly status = 409;

  constructor(cause: unknown) {
    super("A doctor, room, or pet already occupies this time slot.", { cause });
    this.name = "SlotTakenError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function containsExclusionViolation(
  value: unknown,
  visited = new Set<object>(),
): boolean {
  if (typeof value === "string") {
    return /\b23P01\b/.test(value);
  }

  if (!isRecord(value) || visited.has(value)) {
    return false;
  }

  visited.add(value);

  if (value.code === "23P01") {
    return true;
  }

  // Driver adapter errors nest the SQLSTATE (e.g. meta.driverAdapterError.cause).
  return (
    Object.values(value).some((nested) =>
      containsExclusionViolation(nested, visited),
    ) ||
    containsExclusionViolation(value.cause, visited) ||
    containsExclusionViolation(value.message, visited)
  );
}

export class PetBusyError extends Error {
  readonly code = "PET_BUSY";
  readonly status = 409;

  constructor(cause: unknown) {
    super("The pet already has a visit at this time.", { cause });
    this.name = "PetBusyError";
  }
}

export type ExclusionConstraint = "doctor" | "room" | "pet" | "unknown";

const CONSTRAINTS: Record<string, ExclusionConstraint> = {
  appointments_no_doctor_overlap: "doctor",
  appointments_no_room_overlap: "room",
  appointments_no_pet_overlap: "pet",
};

function findConstraintName(
  value: unknown,
  visited = new Set<object>(),
): string | null {
  if (typeof value === "string") {
    return (
      /\b(appointments_no_(?:doctor|room|pet)_overlap)\b/.exec(value)?.[1] ??
      null
    );
  }
  if (!isRecord(value) || visited.has(value)) return null;
  visited.add(value);
  for (const nested of Object.values(value)) {
    const name = findConstraintName(nested, visited);
    if (name) return name;
  }
  return findConstraintName(value.message, visited);
}

/**
 * Which exclusion constraint (SQLSTATE 23P01) an error violates, or null
 * when it is not an exclusion violation at all.
 */
export function exclusionConstraintOf(
  error: unknown,
): ExclusionConstraint | null {
  if (!containsExclusionViolation(error)) return null;
  const name = findConstraintName(error);
  return name ? CONSTRAINTS[name] : "unknown";
}

/** Unique, foreign-key and missing-row errors that Prisma reports by code. */
export class DatabaseConstraintError extends Error {
  constructor(
    readonly status: 404 | 409,
    readonly code: "ALREADY_EXISTS" | "IN_USE" | "NOT_FOUND",
    message: string,
    cause: unknown,
  ) {
    super(message, { cause });
    this.name = "DatabaseConstraintError";
  }
}

const PRISMA_CODES = {
  // 23505 unique_violation
  P2002: [409, "ALREADY_EXISTS", "A record with this value already exists."],
  // 23503 foreign_key_violation: services check references before writing,
  // so in practice this is a delete of a row that is still referenced.
  P2003: [409, "IN_USE", "The record is still referenced by other data."],
  // Record to update or delete does not exist.
  P2025: [404, "NOT_FOUND", "Not found."],
} as const;

function prismaCodeOf(error: unknown): keyof typeof PRISMA_CODES | null {
  if (!isRecord(error) || typeof error.code !== "string") return null;
  return error.code in PRISMA_CODES
    ? (error.code as keyof typeof PRISMA_CODES)
    : null;
}

export function mapPostgresError(
  error: unknown,
): SlotTakenError | PetBusyError | DatabaseConstraintError | null {
  const constraint = exclusionConstraintOf(error);
  if (constraint !== null) {
    return constraint === "pet"
      ? new PetBusyError(error)
      : new SlotTakenError(error);
  }
  const code = prismaCodeOf(error);
  if (code === null) return null;
  const [status, apiCode, message] = PRISMA_CODES[code];
  return new DatabaseConstraintError(status, apiCode, message, error);
}

/** Driver adapter error kinds that mean the database cannot serve requests. */
const UNAVAILABLE_KINDS = new Set([
  "DatabaseNotReachable",
  "ConnectionClosed",
  "SocketTimeout",
  "TlsConnectionError",
  "TooManyConnections",
]);

/**
 * SQLSTATEs: 57014 query_canceled (statement timeout), 57P01-57P03 server
 * shutting down or not accepting connections, 53300 too_many_connections.
 */
const UNAVAILABLE_SQLSTATES = new Set([
  "57014",
  "57P01",
  "57P02",
  "57P03",
  "53300",
]);

/** Prisma codes for an unreachable server and connection timeouts. */
const UNAVAILABLE_PRISMA_CODES = new Set(["P1001", "P1002", "P1008", "P1017"]);

const UNAVAILABLE_MESSAGE =
  /connection timeout|Connection terminated|timeout exceeded when trying to connect|Query read timeout|Can't reach database server|\bECONNREFUSED\b|\bECONNRESET\b|\bETIMEDOUT\b/i;

function containsUnavailable(value: unknown, visited: Set<object>): boolean {
  if (typeof value === "string") return UNAVAILABLE_MESSAGE.test(value);
  if (!isRecord(value) || visited.has(value)) return false;
  visited.add(value);

  const { code, kind } = value;
  if (typeof kind === "string" && UNAVAILABLE_KINDS.has(kind)) return true;
  if (
    typeof code === "string" &&
    (UNAVAILABLE_SQLSTATES.has(code) ||
      UNAVAILABLE_PRISMA_CODES.has(code) ||
      UNAVAILABLE_MESSAGE.test(code))
  ) {
    return true;
  }

  // Better Auth wraps database errors in its own (the original in `cause`);
  // the driver adapter nests them in `meta.driverAdapterError.cause`.
  return (
    Object.values(value).some((nested) =>
      containsUnavailable(nested, visited),
    ) ||
    containsUnavailable(value.cause, visited) ||
    containsUnavailable(value.message, visited)
  );
}

/**
 * Whether an error means the database is unreachable or too slow (connection
 * or statement timeout), i.e. a temporary outage rather than a bug.
 */
export function isDatabaseUnavailable(error: unknown): boolean {
  return containsUnavailable(error, new Set());
}
