/**
 * Pure appointment rules (plan 7.3-7.5): who may do what and when.
 * Services call these before writing; the database constraints stay the
 * final guarantee against double booking.
 */
import { AppointmentStatus } from "../../generated/prisma/enums";
import type { SlotCheck } from "../availability/compute";
import { ApiError } from "../http/errors";

export type ActorRole = "client" | "reception" | "admin";

/**
 * Who performs an action. `clientId` is the actor's own client profile and
 * is required for the `client` role.
 */
export type Actor = {
  userId: string;
  role: ActorRole;
  clientId?: string;
};

export function isStaff(actor: Actor): boolean {
  return actor.role === "reception" || actor.role === "admin";
}

export function notFound(what = "Appointment"): ApiError {
  return new ApiError(404, "NOT_FOUND", `${what} not found.`);
}

export function conflict(code: string, message: string, details?: unknown) {
  return new ApiError(409, code, message, details);
}

/** The statuses a visit can move to from `confirmed`; all others are terminal. */
export type TargetStatus = "completed" | "no_show" | "cancelled";

/**
 * Plan 7.4 state machine. Throws `409 INVALID_TRANSITION` for anything not
 * allowed. Cancellation timing for clients is checked separately
 * (`assertClientMayChange`).
 */
export function assertTransition(
  from: AppointmentStatus,
  to: TargetStatus,
  context: { actor: Actor; startsAt: Date; now: Date },
): void {
  const invalid = (reason: string) =>
    conflict("INVALID_TRANSITION", `Cannot change ${from} to ${to}.`, {
      from,
      to,
      reason,
    });

  if (from !== AppointmentStatus.confirmed) throw invalid("TERMINAL_STATUS");

  if (to === "cancelled") return;

  if (!isStaff(context.actor)) throw invalid("STAFF_ONLY");
  const started = context.now.getTime() - context.startsAt.getTime();
  if (to === "completed" && started < 0) throw invalid("NOT_STARTED");
  if (to === "no_show" && started <= 0) throw invalid("NOT_STARTED");
}

/**
 * Plan 7.5: a client may cancel or reschedule only while at least
 * `cancellation_window_h` hours remain before the visit.
 */
export function assertClientMayChange(
  startsAt: Date,
  now: Date,
  cancellationWindowH: number,
): void {
  const remainingMs = startsAt.getTime() - now.getTime();
  if (remainingMs < cancellationWindowH * 3_600_000) {
    throw conflict(
      "CANCELLATION_WINDOW_PASSED",
      "The visit can no longer be changed online.",
      { cancellationWindowH },
    );
  }
}

/** Plan 7.3: self-service booking needs a verified e-mail and a complete profile. */
export function assertClientMayBook(profile: {
  emailVerified: boolean;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
}): void {
  if (!profile.emailVerified) {
    throw new ApiError(403, "FORBIDDEN", "E-mail address is not verified.", {
      reason: "EMAIL_NOT_VERIFIED",
    });
  }
  const filled = (value: string | null) => !!value && value.trim().length > 0;
  if (
    !filled(profile.firstName) ||
    !filled(profile.lastName) ||
    !filled(profile.phone)
  ) {
    throw new ApiError(403, "FORBIDDEN", "Profile is incomplete.", {
      reason: "PROFILE_INCOMPLETE",
    });
  }
}

export function assertBelowBookingLimit(
  activeCount: number,
  maxActive: number,
): void {
  if (activeCount >= maxActive) {
    throw conflict(
      "BOOKING_LIMIT_REACHED",
      "The limit of active visits is reached.",
      { maxActiveAppointments: maxActive },
    );
  }
}

/** Maps a failed availability check to the API error contract. */
export function slotCheckError(
  check: Extract<SlotCheck, { ok: false }>,
): ApiError {
  switch (check.reason) {
    case "OFF_GRID":
    case "OUTSIDE_WINDOW":
      return new ApiError(
        400,
        "VALIDATION_ERROR",
        "The requested start time cannot be booked.",
        { reason: check.reason },
      );
    case "PET_BUSY":
      return conflict("PET_BUSY", "The pet already has a visit at this time.");
    case "DOCTOR_UNAVAILABLE":
    case "NO_ROOM":
      return conflict("SLOT_TAKEN", "The time slot is no longer available.", {
        reason: check.reason,
      });
  }
}
