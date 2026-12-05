/** Endpoints for reception and admins (plan section 8, "Staff"); two-factor required. */
import { z } from "zod";

import { AppointmentStatus, PetSpecies } from "../../../generated/prisma/enums";
import {
  bookAppointment,
  bookAppointmentSchema,
  cancelAppointment,
  cancelAppointmentSchema,
  changeAppointmentStatus,
  createUrgentAppointment,
  getAppointment,
  rescheduleAppointment,
  updateStaffNote,
  urgentAppointmentSchema,
} from "../../appointments";
import { getAvailability } from "../../availability";
import {
  createClientByStaff,
  createClientByStaffSchema,
  getClientCard,
  searchClients,
  searchClientsQuerySchema,
} from "../../clients";
import {
  createPet,
  createPetSchema,
  getPetHistory,
  updatePet,
  updatePetSchema,
} from "../../pets";
import { calendarQuerySchema, getCalendar } from "../../staff/calendar";
import { recordVaccination, recordVaccinationSchema } from "../../vaccinations";
import { endpoint } from "../endpoint";
import {
  idParams,
  paginated,
  petSchema,
  slotSchema,
  staffAppointmentSchema,
  staffPetHistorySchema,
  vaccinationSchema,
} from "../schemas";
import { availabilityQuery } from "./client";

const staff = { auth: "staff" } as const;
const read = { name: "staff-read", windowSeconds: 60, max: 300 };
const write = { name: "staff-write", windowSeconds: 60, max: 60 };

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
  visitTypeCode: z.string(),
  petId: z.string(),
  petName: z.string(),
  petSpecies: z.enum(PetSpecies),
  clientId: z.string(),
  clientName: z.string(),
  reason: z.string().nullable(),
  staffNote: z.string().nullable(),
});

export const getStaffCalendar = endpoint({
  ...staff,
  method: "GET",
  path: "/staff/calendar",
  summary: "Visits in a range (max 31 days) grouped by doctor or room",
  tag: "Staff",
  query: calendarQuerySchema,
  rateLimit: read,
  response: z.object({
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
  }),
  handler: ({ query }) => getCalendar(query),
});

export const getStaffAvailability = endpoint({
  ...staff,
  method: "GET",
  path: "/staff/availability",
  summary: "Bookable slots for staff (no min notice)",
  tag: "Staff",
  query: availabilityQuery,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: z.array(slotSchema),
  handler: ({ query }) => getAvailability(query, { audience: "staff" }),
});

export const createStaffClient = endpoint({
  ...staff,
  method: "POST",
  path: "/staff/clients",
  summary: "Create a client account for a visitor (no password; plan 7.9)",
  tag: "Staff",
  body: createClientByStaffSchema,
  status: 201,
  errors: ["EMAIL_ALREADY_REGISTERED"],
  // Account creation is limited per staff member (plan 7.9 step 6).
  rateLimit: { name: "staff-create-client", windowSeconds: 3600, max: 30 },
  response: z.object({
    id: z.string(),
    userId: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
    phone: z.string(),
    emailVerified: z.boolean(),
    createdByStaffId: z.string(),
  }),
  handler: ({ actor, body }) => createClientByStaff(body, actor),
});

export const searchStaffClients = endpoint({
  ...staff,
  method: "GET",
  path: "/staff/clients",
  summary: "Search clients by name, e-mail or phone",
  tag: "Staff",
  query: searchClientsQuerySchema,
  rateLimit: read,
  response: paginated(
    z.object({
      id: z.string(),
      firstName: z.string().nullable(),
      lastName: z.string().nullable(),
      email: z.string(),
      phone: z.string().nullable(),
      emailVerified: z.boolean(),
      activated: z.boolean(),
      petCount: z.number().int(),
    }),
  ),
  handler: ({ query }) => searchClients(query),
});

export const getStaffClient = endpoint({
  ...staff,
  method: "GET",
  path: "/staff/clients/{id}",
  summary: "Client card: profile, pets and visits (audited)",
  tag: "Staff",
  params: idParams,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: z.object({
    id: z.string(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    email: z.string(),
    phone: z.string().nullable(),
    emailVerified: z.boolean(),
    activated: z.boolean(),
    marketingConsent: z.boolean(),
    privacyAcceptedAt: z.string().nullable(),
    createdByStaffId: z.string().nullable(),
    pets: z.array(petSchema),
    appointments: z.array(
      z.object({
        id: z.string(),
        petId: z.string(),
        petName: z.string(),
        startsAt: z.string(),
        endsAt: z.string(),
        status: z.enum(AppointmentStatus),
        visitTypeCode: z.string(),
        doctorName: z.string(),
        isUrgent: z.boolean(),
        version: z.number().int(),
        staffNote: z.string().nullable(),
      }),
    ),
  }),
  handler: ({ actor, params }) => getClientCard(params.id, actor),
});

export const createStaffClientPet = endpoint({
  ...staff,
  method: "POST",
  path: "/staff/clients/{id}/pets",
  summary: "Add a pet to a client",
  tag: "Staff",
  params: idParams,
  body: createPetSchema,
  status: 201,
  errors: ["NOT_FOUND"],
  rateLimit: write,
  response: petSchema,
  handler: ({ actor, params, body }) => createPet(params.id, body, actor),
});

export const getStaffPet = endpoint({
  ...staff,
  method: "GET",
  path: "/staff/pets/{id}",
  summary: "Pet with visits and vaccinations (audited as pet.read)",
  tag: "Staff",
  params: idParams,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: staffPetHistorySchema,
  handler: ({ actor, params }) => getPetHistory(params.id, actor),
});

export const updateStaffPet = endpoint({
  ...staff,
  method: "PATCH",
  path: "/staff/pets/{id}",
  summary: "Edit a pet",
  tag: "Staff",
  params: idParams,
  body: updatePetSchema,
  errors: ["NOT_FOUND"],
  rateLimit: write,
  response: petSchema,
  handler: ({ actor, params, body }) => updatePet(params.id, body, actor),
});

export const bookStaffAppointment = endpoint({
  ...staff,
  method: "POST",
  path: "/staff/appointments",
  summary: "Book a visit for an existing client's pet",
  tag: "Staff",
  body: bookAppointmentSchema,
  status: 201,
  errors: ["NOT_FOUND", "SLOT_TAKEN", "PET_BUSY"],
  rateLimit: write,
  response: staffAppointmentSchema,
  handler: ({ actor, body }) => bookAppointment(body, actor),
});

export const staffAppointmentPatchSchema = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(["completed", "no_show"]).optional(),
    staffNote: z.string().trim().max(2000).nullable().optional(),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    doctorId: z.string().min(1).optional(),
    roomId: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    (v) =>
      [
        v.status !== undefined,
        v.staffNote !== undefined,
        v.startsAt !== undefined ||
          v.doctorId !== undefined ||
          v.roomId !== undefined,
      ].filter(Boolean).length === 1,
    "Change exactly one of: status, staffNote, or time/doctor/room.",
  );

export const patchStaffAppointment = endpoint({
  ...staff,
  method: "PATCH",
  path: "/staff/appointments/{id}",
  summary:
    "Change a visit: status (completed/no_show), staff note, or time/doctor/room; one kind per request",
  tag: "Staff",
  params: idParams,
  body: staffAppointmentPatchSchema,
  errors: [
    "NOT_FOUND",
    "VERSION_CONFLICT",
    "INVALID_TRANSITION",
    "SLOT_TAKEN",
    "PET_BUSY",
  ],
  rateLimit: write,
  response: staffAppointmentSchema,
  handler: async ({ actor, params, body }) => {
    if (body.status) {
      return changeAppointmentStatus(
        params.id,
        { status: body.status, version: body.version },
        actor,
      );
    }
    if (body.staffNote !== undefined) {
      return updateStaffNote(
        params.id,
        { staffNote: body.staffNote, version: body.version },
        actor,
      );
    }
    const startsAt =
      body.startsAt ?? (await getAppointment(params.id, actor)).startsAt;
    return rescheduleAppointment(
      params.id,
      {
        startsAt,
        doctorId: body.doctorId,
        roomId: body.roomId,
        version: body.version,
      },
      actor,
    );
  },
});

export const cancelStaffAppointment = endpoint({
  ...staff,
  method: "POST",
  path: "/staff/appointments/{id}/cancel",
  summary: "Cancel a visit at any time (reason required)",
  tag: "Staff",
  params: idParams,
  body: cancelAppointmentSchema,
  errors: ["NOT_FOUND", "INVALID_TRANSITION", "VERSION_CONFLICT"],
  rateLimit: write,
  response: staffAppointmentSchema,
  handler: ({ actor, params, body }) =>
    cancelAppointment(params.id, body, actor),
});

export const createStaffUrgentAppointment = endpoint({
  ...staff,
  method: "POST",
  path: "/staff/appointments/urgent",
  summary:
    "Urgent visit; 409 CONFLICTS_PRESENT lists visits to move first (details.conflicts)",
  tag: "Staff",
  body: urgentAppointmentSchema,
  status: 201,
  errors: ["NOT_FOUND", "CONFLICTS_PRESENT", "SLOT_TAKEN", "PET_BUSY"],
  rateLimit: write,
  response: staffAppointmentSchema,
  handler: ({ actor, body }) => createUrgentAppointment(body, actor),
});

export const createStaffVaccination = endpoint({
  ...staff,
  method: "POST",
  path: "/staff/vaccinations",
  summary: "Record a vaccination (queues the due-date reminder)",
  tag: "Staff",
  body: recordVaccinationSchema,
  status: 201,
  errors: ["NOT_FOUND"],
  rateLimit: write,
  response: vaccinationSchema.extend({ petId: z.string() }),
  handler: ({ actor, body }) => recordVaccination(body, actor),
});
