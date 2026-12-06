/**
 * Response schemas (DTOs). Parsing a result with them strips every field
 * that is not listed, so client schemas simply do not list staff fields.
 */
import { z } from "zod";

import {
  AppointmentStatus,
  PetSex,
  PetSpecies,
} from "../../generated/prisma/enums";

export const idParams = z.object({ id: z.string().min(1).max(64) });

export const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

export const paginated = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), total: z.number().int() });

export const petSchema = z.object({
  id: z.string(),
  clientId: z.string(),
  name: z.string(),
  species: z.enum(PetSpecies),
  breed: z.string().nullable(),
  sex: z.enum(PetSex),
  birthDate: z.string().nullable(),
  notes: z.string().nullable(),
});

export const slotSchema = z.object({
  startsAt: z.string(),
  endsAt: z.string(),
  doctors: z.array(z.object({ id: z.string(), displayName: z.string() })),
});

const appointmentBase = {
  id: z.string(),
  clientId: z.string(),
  petId: z.string(),
  visitTypeId: z.string(),
  doctorId: z.string(),
  roomId: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.enum(AppointmentStatus),
  isUrgent: z.boolean(),
  reason: z.string().nullable(),
  version: z.number().int(),
  cancelledAt: z.string().nullable(),
  cancellationReason: z.string().nullable(),
};

/** What a client sees of a visit: no staff note. */
export const clientAppointmentSchema = z.object(appointmentBase);
export const staffAppointmentSchema = z.object({
  ...appointmentBase,
  staffNote: z.string().nullable(),
});

const detailsFields = {
  petName: z.string(),
  visitTypeCode: z.string(),
  doctorName: z.string(),
};
export const clientAppointmentDetailsSchema =
  clientAppointmentSchema.extend(detailsFields);
export const staffAppointmentDetailsSchema = staffAppointmentSchema.extend({
  ...detailsFields,
  roomName: z.string(),
  clientName: z.string(),
});

const historyAppointment = {
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.enum(AppointmentStatus),
  visitTypeCode: z.string(),
  doctorName: z.string(),
  isUrgent: z.boolean(),
};
const vaccinationSchema = z.object({
  id: z.string(),
  vaccineName: z.string(),
  administeredOn: z.string(),
  nextDueOn: z.string().nullable(),
  appointmentId: z.string().nullable(),
});
export const clientPetHistorySchema = z.object({
  pet: petSchema,
  appointments: z.array(z.object(historyAppointment)),
  vaccinations: z.array(vaccinationSchema),
});
export const staffPetHistorySchema = z.object({
  pet: petSchema,
  appointments: z.array(
    z.object({ ...historyAppointment, staffNote: z.string().nullable() }),
  ),
  vaccinations: z.array(vaccinationSchema),
});
export { vaccinationSchema };

/** One visit in the reception calendar (`GET /staff/calendar`). */
const calendarAppointment = z.object({
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  occupiedUntil: z.string(),
  status: z.enum(AppointmentStatus),
  isUrgent: z.boolean(),
  version: z.number().int(),
  doctorId: z.string(),
  doctorName: z.string(),
  roomId: z.string(),
  roomName: z.string(),
  visitTypeId: z.string(),
  visitTypeCode: z.string(),
  petId: z.string(),
  petName: z.string(),
  petSpecies: z.enum(PetSpecies),
  clientId: z.string(),
  clientName: z.string(),
  reason: z.string().nullable(),
  staffNote: z.string().nullable(),
});

export const calendarResponseSchema = z.object({
  groupBy: z.enum(["doctor", "room"]),
  groups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unavailable: z.array(
        z.object({
          startsAt: z.string(),
          endsAt: z.string(),
          reason: z.string(),
        }),
      ),
      appointments: z.array(calendarAppointment),
    }),
  ),
});
