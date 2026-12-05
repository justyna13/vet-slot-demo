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

export function mapPostgresError(
  error: unknown,
): SlotTakenError | PetBusyError | null {
  const constraint = exclusionConstraintOf(error);
  if (constraint === null) return null;
  return constraint === "pet"
    ? new PetBusyError(error)
    : new SlotTakenError(error);
}
