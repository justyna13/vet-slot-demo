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

  return (
    containsExclusionViolation(value.meta, visited) ||
    containsExclusionViolation(value.cause, visited) ||
    containsExclusionViolation(value.message, visited)
  );
}

export function mapPostgresError(error: unknown): SlotTakenError | null {
  return containsExclusionViolation(error) ? new SlotTakenError(error) : null;
}
