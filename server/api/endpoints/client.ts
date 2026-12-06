/** Endpoints for signed-in clients (plan section 8, "Client"). */
import { z } from "zod";

import {
  bookAppointment,
  bookAppointmentSchema,
  cancelAppointment,
  cancelAppointmentSchema,
  getAppointment,
  listClientAppointments,
  listMineQuerySchema,
  rescheduleAppointment,
  rescheduleAppointmentSchema,
} from "../../appointments";
import { getAvailability } from "../../availability";
import {
  anonymizeOwnAccount,
  exportOwnData,
  getOwnProfile,
  updateOwnProfile,
  updateProfileSchema,
} from "../../clients";
import {
  createPet,
  createPetSchema,
  deletePet,
  getPet,
  getPetHistory,
  listOwnPets,
  updatePet,
  updatePetSchema,
} from "../../pets";
import { sendRemindersNow } from "../../reminders/send";
import { endpoint } from "../endpoint";
import {
  clientAppointmentDetailsSchema,
  clientAppointmentSchema,
  clientPetHistorySchema,
  idParams,
  localDate,
  paginated,
  petSchema,
  slotSchema,
  vaccinationSchema,
} from "../schemas";

const client = { auth: "user", roles: ["client"] } as const;
const read = { name: "client-read", windowSeconds: 60, max: 120 };
const write = { name: "client-write", windowSeconds: 60, max: 30 };

const profileSchema = z.object({
  id: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  marketingConsent: z.boolean(),
  privacyAcceptedAt: z.string().nullable(),
  profileComplete: z.boolean(),
});

export const getMe = endpoint({
  ...client,
  method: "GET",
  path: "/me",
  summary: "Own profile",
  tag: "Client",
  rateLimit: read,
  response: profileSchema,
  handler: ({ actor }) => getOwnProfile(actor),
});

export const updateMe = endpoint({
  ...client,
  method: "PATCH",
  path: "/me",
  summary: "Update own profile and consents",
  tag: "Client",
  body: updateProfileSchema,
  rateLimit: write,
  response: profileSchema,
  handler: ({ actor, body }) => updateOwnProfile(actor, body),
});

export const listPets = endpoint({
  ...client,
  method: "GET",
  path: "/pets",
  summary: "Own pets",
  tag: "Client",
  rateLimit: read,
  response: z.array(petSchema),
  handler: ({ actor }) => listOwnPets(actor),
});

export const createOwnPet = endpoint({
  ...client,
  method: "POST",
  path: "/pets",
  summary: "Add a pet",
  tag: "Client",
  body: createPetSchema,
  status: 201,
  rateLimit: write,
  response: petSchema,
  handler: ({ actor, body }) => createPet(actor.clientId!, body, actor),
});

export const getOwnPet = endpoint({
  ...client,
  method: "GET",
  path: "/pets/{id}",
  summary: "One own pet",
  tag: "Client",
  params: idParams,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: petSchema,
  handler: ({ actor, params }) => getPet(params.id, actor),
});

export const updateOwnPet = endpoint({
  ...client,
  method: "PATCH",
  path: "/pets/{id}",
  summary: "Edit an own pet",
  tag: "Client",
  params: idParams,
  body: updatePetSchema,
  errors: ["NOT_FOUND"],
  rateLimit: write,
  response: petSchema,
  handler: ({ actor, params, body }) => updatePet(params.id, body, actor),
});

export const deleteOwnPet = endpoint({
  ...client,
  method: "DELETE",
  path: "/pets/{id}",
  summary: "Remove an own pet (soft delete; upcoming visits must be cancelled)",
  tag: "Client",
  params: idParams,
  errors: ["NOT_FOUND", "CONFLICTS_PRESENT"],
  rateLimit: write,
  handler: async ({ actor, params }) => {
    await deletePet(params.id, actor);
  },
});

export const getOwnPetHistory = endpoint({
  ...client,
  method: "GET",
  path: "/pets/{id}/history",
  summary: "Visits and vaccinations of an own pet",
  tag: "Client",
  params: idParams,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: clientPetHistorySchema,
  handler: ({ actor, params }) => getPetHistory(params.id, actor),
});

export const availabilityQuery = z.object({
  visitTypeId: z.string().min(1),
  date: localDate,
  doctorId: z.string().min(1).optional(),
  petId: z.string().min(1).optional(),
  /** For rescheduling: ignore this visit's own occupancy. */
  excludeAppointmentId: z.string().min(1).optional(),
});

export const getClientAvailability = endpoint({
  ...client,
  method: "GET",
  path: "/availability",
  summary: "Bookable slots of one clinic-local date",
  tag: "Client",
  query: availabilityQuery,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: z.array(slotSchema),
  handler: ({ actor, query }) =>
    getAvailability(query, { audience: "client", clientId: actor.clientId }),
});

export const bookOwnAppointment = endpoint({
  ...client,
  method: "POST",
  path: "/appointments",
  summary: "Book a visit for an own pet (confirmed immediately)",
  tag: "Client",
  body: bookAppointmentSchema,
  status: 201,
  errors: ["NOT_FOUND", "SLOT_TAKEN", "PET_BUSY", "BOOKING_LIMIT_REACHED"],
  rateLimit: { name: "client-booking", windowSeconds: 60, max: 20 },
  response: clientAppointmentSchema,
  afterSuccess: sendRemindersNow,
  handler: ({ actor, body }) => bookAppointment(body, actor),
});

export const listMyAppointments = endpoint({
  ...client,
  method: "GET",
  path: "/appointments/mine",
  summary: "Own visits: upcoming (nearest first) or history (newest first)",
  tag: "Client",
  query: listMineQuerySchema,
  rateLimit: read,
  response: paginated(clientAppointmentDetailsSchema),
  handler: ({ actor, query }) => listClientAppointments(actor, query),
});

export const getOwnAppointment = endpoint({
  ...client,
  method: "GET",
  path: "/appointments/{id}",
  summary: "One own visit",
  tag: "Client",
  params: idParams,
  errors: ["NOT_FOUND"],
  rateLimit: read,
  response: clientAppointmentDetailsSchema,
  handler: ({ actor, params }) => getAppointment(params.id, actor),
});

export const cancelOwnAppointment = endpoint({
  ...client,
  method: "POST",
  path: "/appointments/{id}/cancel",
  summary: "Cancel an own visit (at least cancellation_window_h before it)",
  tag: "Client",
  params: idParams,
  body: cancelAppointmentSchema,
  errors: [
    "NOT_FOUND",
    "INVALID_TRANSITION",
    "CANCELLATION_WINDOW_PASSED",
    "VERSION_CONFLICT",
  ],
  rateLimit: write,
  response: clientAppointmentSchema,
  afterSuccess: sendRemindersNow,
  handler: ({ actor, params, body }) =>
    cancelAppointment(params.id, body ?? {}, actor),
});

export const rescheduleOwnAppointment = endpoint({
  ...client,
  method: "POST",
  path: "/appointments/{id}/reschedule",
  summary: "Move an own visit (at least cancellation_window_h before it)",
  tag: "Client",
  params: idParams,
  body: rescheduleAppointmentSchema.omit({ roomId: true }),
  errors: [
    "NOT_FOUND",
    "INVALID_TRANSITION",
    "CANCELLATION_WINDOW_PASSED",
    "VERSION_CONFLICT",
    "SLOT_TAKEN",
    "PET_BUSY",
  ],
  rateLimit: write,
  response: clientAppointmentSchema,
  afterSuccess: sendRemindersNow,
  handler: ({ actor, params, body }) =>
    rescheduleAppointment(params.id, body, actor),
});

const meta = ({ ip, request }: { ip: string; request: Request }) => ({
  ip,
  userAgent: request.headers.get("user-agent"),
});

const dataExportSchema = z.object({
  exportedAt: z.string(),
  profile: z.object({
    id: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    phone: z.string().nullable(),
    marketingConsent: z.boolean(),
    privacyAcceptedAt: z.string().nullable(),
    accountCreatedAt: z.string(),
  }),
  pets: z.array(
    petSchema.extend({
      deletedAt: z.string().nullable(),
      vaccinations: z.array(vaccinationSchema),
    }),
  ),
  appointments: z.array(
    z.object({
      id: z.string(),
      petId: z.string(),
      petName: z.string(),
      visitTypeCode: z.string(),
      doctorName: z.string(),
      startsAt: z.string(),
      endsAt: z.string(),
      status: z.enum(["confirmed", "completed", "cancelled", "no_show"]),
      isUrgent: z.boolean(),
      reason: z.string().nullable(),
      cancelledAt: z.string().nullable(),
      cancellationReason: z.string().nullable(),
    }),
  ),
});

export const exportMyData = endpoint({
  ...client,
  method: "GET",
  path: "/me/data-export",
  summary:
    "Download own profile, pets, visits and vaccinations as a JSON file (audited)",
  tag: "Client",
  // Plan 7.8: no re-authentication, so the export is limited instead.
  rateLimit: { name: "data-export", windowSeconds: 3600, max: 5 },
  response: dataExportSchema,
  handler: async (context) => {
    const data = dataExportSchema.parse(
      await exportOwnData(context.actor, meta(context)),
    );
    return Response.json(data, {
      headers: {
        "content-disposition": `attachment; filename="vetslot-data-${data.exportedAt.slice(0, 10)}.json"`,
        "cache-control": "no-store",
      },
    });
  },
});

export const deleteMe = endpoint({
  ...client,
  method: "DELETE",
  path: "/me",
  summary:
    "Delete own account: personal data is anonymised, upcoming visits are cancelled, all sessions end",
  tag: "Client",
  rateLimit: write,
  handler: async (context) => {
    await anonymizeOwnAccount(context.actor, meta(context));
  },
});
