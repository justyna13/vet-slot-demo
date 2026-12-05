/**
 * Clinic configuration (plan section 8, "Admin" CRUD and settings). Plan
 * section 3 lets reception *read* doctors, rooms, visit types and schedules,
 * so the GETs allow both staff roles; every write is admin-only and audited.
 */
import { z } from "zod";

import { RoomType } from "../../../generated/prisma/enums";
import {
  createDoctor,
  createDoctorSchema,
  createRoom,
  createRoomSchema,
  createSpecialization,
  createVisitType,
  createVisitTypeSchema,
  deleteDoctor,
  deleteRoom,
  deleteSpecialization,
  deleteVisitType,
  getDoctor,
  getRoom,
  getVisitType,
  listDoctors,
  listRooms,
  listSpecializations,
  listVisitTypes,
  specializationSchema,
  updateDoctor,
  updateDoctorSchema,
  updateRoom,
  updateRoomSchema,
  updateSpecialization,
  updateVisitType,
  updateVisitTypeSchema,
} from "../../admin/catalog";
import {
  createRoomBlock,
  createRoomBlockSchema,
  createTimeOff,
  createTimeOffSchema,
  createWorkingHours,
  createWorkingHoursSchema,
  deleteRoomBlock,
  deleteTimeOff,
  deleteWorkingHours,
  listRoomBlocks,
  listTimeOff,
  listWorkingHours,
  roomBlockQuerySchema,
  timeOffQuerySchema,
  updateRoomBlock,
  updateRoomBlockSchema,
  updateTimeOff,
  updateTimeOffSchema,
  updateWorkingHours,
  updateWorkingHoursSchema,
  workingHoursQuerySchema,
} from "../../admin/schedule";
import {
  getSettings,
  updateSettings,
  updateSettingsSchema,
} from "../../admin/settings";
import type { Actor } from "../../auth/actor";
import { endpoint } from "../endpoint";
import { idParams } from "../schemas";

const reader = {
  auth: "staff",
  roles: ["reception", "admin"],
  tag: "Admin",
  rateLimit: { name: "admin-read", windowSeconds: 60, max: 300 },
} as const;
const writer = {
  auth: "staff",
  roles: ["admin"],
  tag: "Admin",
  rateLimit: { name: "admin-write", windowSeconds: 60, max: 60 },
} as const;

/** The acting admin plus request details for the audit entry. */
const by = (context: { actor: Actor; ip: string; request: Request }) => ({
  actor: context.actor,
  meta: {
    ip: context.ip,
    userAgent: context.request.headers.get("user-agent"),
  },
});

// ---------------------------------------------------------------- doctors

const doctorSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  active: z.boolean(),
  specializations: z.array(z.object({ id: z.string(), code: z.string() })),
});

export const adminListDoctors = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/doctors",
  summary: "All doctors, active and inactive",
  response: z.array(doctorSchema),
  handler: () => listDoctors(),
});

export const adminGetDoctor = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/doctors/{id}",
  summary: "One doctor",
  params: idParams,
  errors: ["NOT_FOUND"],
  response: doctorSchema,
  handler: ({ params }) => getDoctor(params.id),
});

export const adminCreateDoctor = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/doctors",
  summary: "Add a doctor",
  body: createDoctorSchema,
  status: 201,
  errors: ["NOT_FOUND"],
  response: doctorSchema,
  handler: (context) => createDoctor(context.body, by(context)),
});

export const adminUpdateDoctor = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/doctors/{id}",
  summary: "Edit a doctor; `active: false` hides them from booking",
  params: idParams,
  body: updateDoctorSchema,
  errors: ["NOT_FOUND"],
  response: doctorSchema,
  handler: (context) =>
    updateDoctor(context.params.id, context.body, by(context)),
});

export const adminDeleteDoctor = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/doctors/{id}",
  summary: "Delete a doctor who has no visits (otherwise deactivate)",
  params: idParams,
  errors: ["NOT_FOUND", "IN_USE"],
  handler: (context) => deleteDoctor(context.params.id, by(context)),
});

// ------------------------------------------------------------------ rooms

const roomSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(RoomType),
  active: z.boolean(),
});

export const adminListRooms = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/rooms",
  summary: "All rooms, active and inactive",
  response: z.array(roomSchema),
  handler: () => listRooms(),
});

export const adminGetRoom = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/rooms/{id}",
  summary: "One room",
  params: idParams,
  errors: ["NOT_FOUND"],
  response: roomSchema,
  handler: ({ params }) => getRoom(params.id),
});

export const adminCreateRoom = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/rooms",
  summary: "Add a room",
  body: createRoomSchema,
  status: 201,
  response: roomSchema,
  handler: (context) => createRoom(context.body, by(context)),
});

export const adminUpdateRoom = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/rooms/{id}",
  summary: "Edit a room; `active: false` takes it out of room assignment",
  params: idParams,
  body: updateRoomSchema,
  errors: ["NOT_FOUND"],
  response: roomSchema,
  handler: (context) =>
    updateRoom(context.params.id, context.body, by(context)),
});

export const adminDeleteRoom = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/rooms/{id}",
  summary: "Delete a room that has no visits (otherwise deactivate)",
  params: idParams,
  errors: ["NOT_FOUND", "IN_USE"],
  handler: (context) => deleteRoom(context.params.id, by(context)),
});

// ------------------------------------------------------------ visit types

const visitTypeSchema = z.object({
  id: z.string(),
  code: z.string(),
  durationMin: z.number().int(),
  bufferMin: z.number().int(),
  roomType: z.enum(RoomType),
  requiredSpecializationId: z.string().nullable(),
  priceCents: z.number().int(),
  active: z.boolean(),
});

export const adminListVisitTypes = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/visit-types",
  summary: "All visit types, active and inactive",
  response: z.array(visitTypeSchema),
  handler: () => listVisitTypes(),
});

export const adminGetVisitType = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/visit-types/{id}",
  summary: "One visit type",
  params: idParams,
  errors: ["NOT_FOUND"],
  response: visitTypeSchema,
  handler: ({ params }) => getVisitType(params.id),
});

export const adminCreateVisitType = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/visit-types",
  summary: "Add a visit type (names come from i18n keys by `code`)",
  body: createVisitTypeSchema,
  status: 201,
  errors: ["NOT_FOUND", "ALREADY_EXISTS"],
  response: visitTypeSchema,
  handler: (context) => createVisitType(context.body, by(context)),
});

export const adminUpdateVisitType = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/visit-types/{id}",
  summary: "Edit a visit type; booked visits keep their times",
  params: idParams,
  body: updateVisitTypeSchema,
  errors: ["NOT_FOUND", "ALREADY_EXISTS"],
  response: visitTypeSchema,
  handler: (context) =>
    updateVisitType(context.params.id, context.body, by(context)),
});

export const adminDeleteVisitType = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/visit-types/{id}",
  summary: "Delete a visit type that has no visits (otherwise deactivate)",
  params: idParams,
  errors: ["NOT_FOUND", "IN_USE"],
  handler: (context) => deleteVisitType(context.params.id, by(context)),
});

// -------------------------------------------------------- specializations

const specializationResponse = z.object({ id: z.string(), code: z.string() });

export const adminListSpecializations = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/specializations",
  summary: "All specializations",
  response: z.array(specializationResponse),
  handler: () => listSpecializations(),
});

export const adminCreateSpecialization = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/specializations",
  summary: "Add a specialization",
  body: specializationSchema,
  status: 201,
  errors: ["ALREADY_EXISTS"],
  response: specializationResponse,
  handler: (context) => createSpecialization(context.body, by(context)),
});

export const adminUpdateSpecialization = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/specializations/{id}",
  summary: "Rename a specialization code",
  params: idParams,
  body: specializationSchema,
  errors: ["NOT_FOUND", "ALREADY_EXISTS"],
  response: specializationResponse,
  handler: (context) =>
    updateSpecialization(context.params.id, context.body, by(context)),
});

export const adminDeleteSpecialization = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/specializations/{id}",
  summary: "Delete a specialization no visit type requires",
  params: idParams,
  errors: ["NOT_FOUND", "IN_USE"],
  handler: (context) => deleteSpecialization(context.params.id, by(context)),
});

// ---------------------------------------------------------- working hours

const workingHoursSchema = z.object({
  id: z.string(),
  doctorId: z.string(),
  weekday: z.number().int(),
  startTime: z.string(),
  endTime: z.string(),
});

export const adminListWorkingHours = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/working-hours",
  summary:
    "Weekly working hours (clinic-local HH:MM), optionally of one doctor",
  query: workingHoursQuerySchema,
  response: z.array(workingHoursSchema),
  handler: ({ query }) => listWorkingHours(query),
});

export const adminCreateWorkingHours = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/working-hours",
  summary: "Add a working interval; it must not overlap the doctor's others",
  body: createWorkingHoursSchema,
  status: 201,
  errors: ["NOT_FOUND", "CONFLICTS_PRESENT", "ALREADY_EXISTS"],
  response: workingHoursSchema,
  handler: (context) => createWorkingHours(context.body, by(context)),
});

export const adminUpdateWorkingHours = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/working-hours/{id}",
  summary: "Change a working interval",
  params: idParams,
  body: updateWorkingHoursSchema,
  errors: ["NOT_FOUND", "CONFLICTS_PRESENT", "ALREADY_EXISTS"],
  response: workingHoursSchema,
  handler: (context) =>
    updateWorkingHours(context.params.id, context.body, by(context)),
});

export const adminDeleteWorkingHours = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/working-hours/{id}",
  summary: "Remove a working interval",
  params: idParams,
  errors: ["NOT_FOUND"],
  handler: (context) => deleteWorkingHours(context.params.id, by(context)),
});

// ------------------------------------------- time off and room blocks

const affected = z.array(
  z.object({ id: z.string(), startsAt: z.string(), endsAt: z.string() }),
);
const range = {
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  reason: z.string(),
};
const timeOffSchema = z.object({ ...range, doctorId: z.string() });
const timeOffWrite = timeOffSchema.extend({
  /** Confirmed visits inside the range; they are not moved automatically. */
  affectedAppointments: affected,
});
const roomBlockSchema = z.object({ ...range, roomId: z.string() });
const roomBlockWrite = roomBlockSchema.extend({
  affectedAppointments: affected,
});

export const adminListTimeOff = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/time-off",
  summary: "Doctors' time off (max 500), filtered by doctor and range",
  query: timeOffQuerySchema,
  response: z.array(timeOffSchema),
  handler: ({ query }) => listTimeOff(query),
});

export const adminCreateTimeOff = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/time-off",
  summary: "Add time off; lists the confirmed visits it overlaps",
  body: createTimeOffSchema,
  status: 201,
  errors: ["NOT_FOUND"],
  response: timeOffWrite,
  handler: (context) => createTimeOff(context.body, by(context)),
});

export const adminUpdateTimeOff = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/time-off/{id}",
  summary: "Change time off",
  params: idParams,
  body: updateTimeOffSchema,
  errors: ["NOT_FOUND"],
  response: timeOffWrite,
  handler: (context) =>
    updateTimeOff(context.params.id, context.body, by(context)),
});

export const adminDeleteTimeOff = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/time-off/{id}",
  summary: "Remove time off",
  params: idParams,
  errors: ["NOT_FOUND"],
  handler: (context) => deleteTimeOff(context.params.id, by(context)),
});

export const adminListRoomBlocks = endpoint({
  ...reader,
  method: "GET",
  path: "/admin/room-blocks",
  summary: "Room blocks (max 500), filtered by room and range",
  query: roomBlockQuerySchema,
  response: z.array(roomBlockSchema),
  handler: ({ query }) => listRoomBlocks(query),
});

export const adminCreateRoomBlock = endpoint({
  ...writer,
  method: "POST",
  path: "/admin/room-blocks",
  summary: "Block a room; lists the confirmed visits it overlaps",
  body: createRoomBlockSchema,
  status: 201,
  errors: ["NOT_FOUND"],
  response: roomBlockWrite,
  handler: (context) => createRoomBlock(context.body, by(context)),
});

export const adminUpdateRoomBlock = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/room-blocks/{id}",
  summary: "Change a room block",
  params: idParams,
  body: updateRoomBlockSchema,
  errors: ["NOT_FOUND"],
  response: roomBlockWrite,
  handler: (context) =>
    updateRoomBlock(context.params.id, context.body, by(context)),
});

export const adminDeleteRoomBlock = endpoint({
  ...writer,
  method: "DELETE",
  path: "/admin/room-blocks/{id}",
  summary: "Remove a room block",
  params: idParams,
  errors: ["NOT_FOUND"],
  handler: (context) => deleteRoomBlock(context.params.id, by(context)),
});

// --------------------------------------------------------------- settings

const settingsSchema = z.object({
  name: z.string(),
  timezone: z.string(),
  slotStepMin: z.number().int(),
  cancellationWindowH: z.number().int(),
  bookingHorizonDays: z.number().int(),
  minNoticeMin: z.number().int(),
  maxActiveAppointments: z.number().int(),
  updatedAt: z.string(),
});

export const adminGetSettings = endpoint({
  ...writer,
  rateLimit: reader.rateLimit,
  method: "GET",
  path: "/admin/settings",
  summary: "Clinic settings",
  response: settingsSchema,
  handler: () => getSettings(),
});

export const adminUpdateSettings = endpoint({
  ...writer,
  method: "PATCH",
  path: "/admin/settings",
  summary: "Change clinic settings (the time zone is read-only)",
  body: updateSettingsSchema,
  response: settingsSchema,
  handler: (context) => updateSettings(context.body, by(context)),
});
