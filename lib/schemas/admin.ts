/**
 * Admin catalog fields shared by the services (`server/admin/catalog`) and
 * the admin forms, so the browser checks what the server checks.
 * Browser-safe imports only.
 */
import { z } from "zod";

import { RoomType } from "../../generated/prisma/enums";

export const ROOM_TYPES = Object.values(RoomType);
export type RoomTypeValue = (typeof ROOM_TYPES)[number];

/**
 * Stable identifiers such as visit type and specialization codes:
 * lower_snake_case, 2-40 characters. No message here, so forms show the
 * translated `validation.*` text.
 */
export const catalogCode = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);

export const catalogFields = {
  doctorName: z.string().trim().min(1).max(100),
  roomName: z.string().trim().min(1).max(60),
  roomType: z.enum(RoomType),
  durationMin: z.number().int().min(5).max(480),
  bufferMin: z.number().int().min(0).max(120),
  priceCents: z.number().int().min(0).max(10_000_000),
};

export const doctorFormSchema = z.object({
  displayName: catalogFields.doctorName,
  active: z.boolean(),
  specializationIds: z.array(z.string()).max(20),
});

export const roomFormSchema = z.object({
  name: catalogFields.roomName,
  type: catalogFields.roomType,
  active: z.boolean(),
});

/** Price as typed in złoty: "150", "152,50" or "152.5". */
const priceZloty = z
  .string()
  .trim()
  .regex(/^\d{1,6}([.,]\d{1,2})?$/)
  .refine((value) => zlotyToCents(value) <= 10_000_000);

export const visitTypeFormSchema = z.object({
  code: catalogCode,
  durationMin: catalogFields.durationMin,
  bufferMin: catalogFields.bufferMin,
  roomType: catalogFields.roomType,
  /** "" means no specialization is required. */
  requiredSpecializationId: z.string(),
  price: priceZloty,
  active: z.boolean(),
});

export function zlotyToCents(value: string) {
  return Math.round(Number(value.replace(",", ".")) * 100);
}

/** "150" for whole złoty, otherwise "152,50" (the form's own format). */
export function centsToZloty(cents: number) {
  return cents % 100 === 0
    ? String(cents / 100)
    : (cents / 100).toFixed(2).replace(".", ",");
}

export type AdminSpecialization = { id: string; code: string };

export type AdminDoctor = {
  id: string;
  displayName: string;
  active: boolean;
  specializations: AdminSpecialization[];
};

export type AdminRoom = {
  id: string;
  name: string;
  type: RoomTypeValue;
  active: boolean;
};

export type AdminVisitType = {
  id: string;
  code: string;
  durationMin: number;
  bufferMin: number;
  roomType: RoomTypeValue;
  requiredSpecializationId: string | null;
  priceCents: number;
  active: boolean;
};

// ----------------------------------------------------------------- schedule

/** Clinic wall-clock time, "HH:MM". */
export const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** ISO weekday: 1 = Monday ... 7 = Sunday. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export const workingHoursFormSchema = z.object({
  weekday: z.number().int().min(1).max(7),
  startTime: timeOfDaySchema,
  endTime: timeOfDaySchema,
});

/** Time off or a room block as typed: clinic-local dates and times. */
export const rangeFormSchema = z.object({
  resourceId: z.string().min(1),
  /** Whole days: from the start of `startDate` to the end of `endDate`. */
  allDay: z.boolean(),
  startDate: isoDate,
  startTime: z.string(),
  endDate: isoDate,
  endTime: z.string(),
  reason: z.string().trim().min(1).max(200),
});

export type AdminWorkingHours = {
  id: string;
  doctorId: string;
  weekday: number;
  startTime: string;
  endTime: string;
};

export type AdminRange = {
  id: string;
  /** The doctor (time off) or room (room block). */
  resourceId: string;
  startsAt: string;
  endsAt: string;
  reason: string;
};

export type AffectedAppointment = {
  id: string;
  startsAt: string;
  endsAt: string;
};
