import { z } from "zod";

const id = z.string().min(1).max(64);
/**
 * ISO 8601 instant. Also accepts a Date so that parsing an already parsed
 * input again (endpoint, then service) gives the same result.
 */
const instant = z
  .union([z.iso.datetime({ offset: true }), z.date()])
  .transform((v) => new Date(v));

export const bookAppointmentSchema = z.object({
  petId: id,
  visitTypeId: id,
  doctorId: id,
  startsAt: instant,
  reason: z.string().trim().max(500).optional(),
});
export type BookAppointmentInput = z.input<typeof bookAppointmentSchema>;

export const cancelAppointmentSchema = z.object({
  reason: z.string().trim().min(1).max(500).optional(),
  /** Optimistic locking; when omitted the version read in the service is used. */
  version: z.number().int().positive().optional(),
});
export type CancelAppointmentInput = z.input<typeof cancelAppointmentSchema>;

export const rescheduleAppointmentSchema = z.object({
  startsAt: instant,
  /** Defaults to the current doctor. */
  doctorId: id.optional(),
  /** Staff only: a specific room (must be free); otherwise chosen automatically. */
  roomId: id.optional(),
  version: z.number().int().positive().optional(),
});
export type RescheduleAppointmentInput = z.input<
  typeof rescheduleAppointmentSchema
>;

export const changeStatusSchema = z.object({
  status: z.enum(["completed", "no_show"]),
  version: z.number().int().positive(),
});
export type ChangeStatusInput = z.input<typeof changeStatusSchema>;

export const urgentAppointmentSchema = z.object({
  petId: id,
  visitTypeId: id,
  doctorId: id,
  startsAt: instant,
  reason: z.string().trim().max(500).optional(),
});
export type UrgentAppointmentInput = z.input<typeof urgentAppointmentSchema>;

export const updateStaffNoteSchema = z.object({
  staffNote: z.string().trim().max(2000).nullable(),
  version: z.number().int().positive(),
});
export type UpdateStaffNoteInput = z.input<typeof updateStaffNoteSchema>;
