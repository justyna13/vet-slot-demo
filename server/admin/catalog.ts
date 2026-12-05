/**
 * Admin CRUD for doctors, rooms, visit types and specializations (plan
 * section 8, "Admin"). Rows that visits point to are never deleted: the
 * DELETE answers `409 IN_USE` and the admin deactivates them instead.
 */
import { z } from "zod";

import type { Prisma } from "../../generated/prisma/client";
import { RoomType } from "../../generated/prisma/enums";
import { assertNotDemoRestricted } from "../auth/demo";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import {
  auditedWrite,
  changesOf,
  code,
  id,
  notFound,
  patchOf,
  type AdminContext,
  type Tx,
} from "./shared";

function inUse(what: string, appointments: number) {
  return new ApiError(
    409,
    "IN_USE",
    `The ${what} has visits; deactivate it instead.`,
    { appointments },
  );
}

// ---------------------------------------------------------------- doctors

const doctorFields = {
  displayName: z.string().trim().min(1).max(100),
  active: z.boolean(),
  /** Replaces the doctor's specializations. */
  specializationIds: z.array(id).max(20),
};
export const createDoctorSchema = z
  .object({
    displayName: doctorFields.displayName,
    active: doctorFields.active.optional(),
    specializationIds: doctorFields.specializationIds.optional(),
  })
  .strict();
export const updateDoctorSchema = patchOf(doctorFields);

const doctorInclude = {
  specializations: {
    select: { specialization: { select: { id: true, code: true } } },
  },
} as const satisfies Prisma.DoctorInclude;

type DoctorRow = Prisma.DoctorGetPayload<{ include: typeof doctorInclude }>;

function toDoctorDto(row: DoctorRow) {
  return {
    id: row.id,
    displayName: row.displayName,
    active: row.active,
    specializations: row.specializations
      .map((s) => s.specialization)
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}

async function assertSpecializationsExist(tx: Tx, ids: string[]) {
  const found = await tx.specialization.count({ where: { id: { in: ids } } });
  if (found !== ids.length) {
    throw new ApiError(404, "NOT_FOUND", "Specialization not found.", {
      field: "specializationIds",
    });
  }
}

export async function listDoctors() {
  const rows = await prisma.doctor.findMany({
    include: doctorInclude,
    orderBy: { displayName: "asc" },
  });
  return rows.map(toDoctorDto);
}

export async function getDoctor(doctorId: string) {
  const row = await prisma.doctor.findUnique({
    where: { id: doctorId },
    include: doctorInclude,
  });
  if (!row) throw notFound("Doctor");
  return toDoctorDto(row);
}

export function createDoctor(
  rawInput: z.input<typeof createDoctorSchema>,
  context: AdminContext,
) {
  const input = createDoctorSchema.parse(rawInput);
  const specializationIds = [...new Set(input.specializationIds ?? [])];
  return auditedWrite(
    context,
    { action: "doctor.created", entity: "doctors" },
    async (tx) => {
      await assertSpecializationsExist(tx, specializationIds);
      const row = await tx.doctor.create({
        data: {
          displayName: input.displayName,
          active: input.active ?? true,
          specializations: {
            create: specializationIds.map((specializationId) => ({
              specializationId,
            })),
          },
        },
        include: doctorInclude,
      });
      const result = toDoctorDto(row);
      return { result, entityId: row.id, metadata: result };
    },
  );
}

export function updateDoctor(
  doctorId: string,
  rawInput: z.input<typeof updateDoctorSchema>,
  context: AdminContext,
) {
  const input = updateDoctorSchema.parse(rawInput);
  if (input.active === false) assertNotDemoRestricted(context.actor.userId);
  const specializationIds = input.specializationIds
    ? [...new Set(input.specializationIds)]
    : undefined;
  return auditedWrite(
    context,
    { action: "doctor.updated", entity: "doctors" },
    async (tx) => {
      const before = await tx.doctor.findUnique({
        where: { id: doctorId },
        include: doctorInclude,
      });
      if (!before) throw notFound("Doctor");
      if (specializationIds)
        await assertSpecializationsExist(tx, specializationIds);

      const row = await tx.doctor.update({
        where: { id: doctorId },
        data: {
          displayName: input.displayName,
          active: input.active,
          ...(specializationIds
            ? {
                specializations: {
                  deleteMany: {},
                  create: specializationIds.map((specializationId) => ({
                    specializationId,
                  })),
                },
              }
            : {}),
        },
        include: doctorInclude,
      });
      const beforeDto = toDoctorDto(before);
      return {
        result: toDoctorDto(row),
        entityId: doctorId,
        metadata: changesOf(
          {
            ...beforeDto,
            specializationIds: beforeDto.specializations
              .map((s) => s.id)
              .sort(),
          },
          { ...input, specializationIds: specializationIds?.sort() },
        ),
      };
    },
  );
}

/** Deletes a doctor without visits (with their hours and time off). */
export function deleteDoctor(doctorId: string, context: AdminContext) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "doctor.deleted", entity: "doctors" },
    async (tx) => {
      const row = await tx.doctor.findUnique({ where: { id: doctorId } });
      if (!row) throw notFound("Doctor");
      const appointments = await tx.appointment.count({ where: { doctorId } });
      if (appointments > 0) throw inUse("doctor", appointments);
      await tx.doctor.delete({ where: { id: doctorId } });
      return {
        result: undefined,
        entityId: doctorId,
        metadata: { displayName: row.displayName },
      };
    },
  );
}

// ------------------------------------------------------------------ rooms

const roomFields = {
  name: z.string().trim().min(1).max(60),
  type: z.enum(RoomType),
  active: z.boolean(),
};
export const createRoomSchema = z
  .object({ ...roomFields, active: roomFields.active.optional() })
  .strict();
export const updateRoomSchema = patchOf(roomFields);

const roomSelect = { id: true, name: true, type: true, active: true } as const;

export function listRooms() {
  return prisma.room.findMany({ select: roomSelect, orderBy: { name: "asc" } });
}

export async function getRoom(roomId: string) {
  const row = await prisma.room.findUnique({
    where: { id: roomId },
    select: roomSelect,
  });
  if (!row) throw notFound("Room");
  return row;
}

export function createRoom(
  rawInput: z.input<typeof createRoomSchema>,
  context: AdminContext,
) {
  const input = createRoomSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "room.created", entity: "rooms" },
    async (tx) => {
      const row = await tx.room.create({
        data: { ...input, active: input.active ?? true },
        select: roomSelect,
      });
      return { result: row, entityId: row.id, metadata: row };
    },
  );
}

export function updateRoom(
  roomId: string,
  rawInput: z.input<typeof updateRoomSchema>,
  context: AdminContext,
) {
  const input = updateRoomSchema.parse(rawInput);
  if (input.active === false) assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "room.updated", entity: "rooms" },
    async (tx) => {
      const before = await tx.room.findUnique({ where: { id: roomId } });
      if (!before) throw notFound("Room");
      const row = await tx.room.update({
        where: { id: roomId },
        data: input,
        select: roomSelect,
      });
      return {
        result: row,
        entityId: roomId,
        metadata: changesOf(before, input),
      };
    },
  );
}

/** Deletes a room without visits (with its blocks). */
export function deleteRoom(roomId: string, context: AdminContext) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "room.deleted", entity: "rooms" },
    async (tx) => {
      const row = await tx.room.findUnique({ where: { id: roomId } });
      if (!row) throw notFound("Room");
      const appointments = await tx.appointment.count({ where: { roomId } });
      if (appointments > 0) throw inUse("room", appointments);
      await tx.room.delete({ where: { id: roomId } });
      return {
        result: undefined,
        entityId: roomId,
        metadata: { name: row.name },
      };
    },
  );
}

// ------------------------------------------------------------ visit types

const visitTypeFields = {
  /** Display names come from i18n keys `visitTypes.<code>.*`. */
  code,
  durationMin: z.number().int().min(5).max(480),
  bufferMin: z.number().int().min(0).max(120),
  roomType: z.enum(RoomType),
  requiredSpecializationId: id.nullable(),
  priceCents: z.number().int().min(0).max(10_000_000),
  active: z.boolean(),
};
export const createVisitTypeSchema = z
  .object({
    ...visitTypeFields,
    bufferMin: visitTypeFields.bufferMin.optional(),
    requiredSpecializationId:
      visitTypeFields.requiredSpecializationId.optional(),
    active: visitTypeFields.active.optional(),
  })
  .strict();
export const updateVisitTypeSchema = patchOf(visitTypeFields);

const visitTypeSelect = {
  id: true,
  code: true,
  durationMin: true,
  bufferMin: true,
  roomType: true,
  requiredSpecializationId: true,
  priceCents: true,
  active: true,
} as const;

async function assertSpecializationExists(
  tx: Tx,
  specializationId: string | null | undefined,
) {
  if (!specializationId) return;
  const found = await tx.specialization.findUnique({
    where: { id: specializationId },
  });
  if (!found) {
    throw new ApiError(404, "NOT_FOUND", "Specialization not found.", {
      field: "requiredSpecializationId",
    });
  }
}

export function listVisitTypes() {
  return prisma.visitType.findMany({
    select: visitTypeSelect,
    orderBy: { code: "asc" },
  });
}

export async function getVisitType(visitTypeId: string) {
  const row = await prisma.visitType.findUnique({
    where: { id: visitTypeId },
    select: visitTypeSelect,
  });
  if (!row) throw notFound("Visit type");
  return row;
}

export function createVisitType(
  rawInput: z.input<typeof createVisitTypeSchema>,
  context: AdminContext,
) {
  const input = createVisitTypeSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "visit_type.created", entity: "visit_types" },
    async (tx) => {
      await assertSpecializationExists(tx, input.requiredSpecializationId);
      const row = await tx.visitType.create({
        data: {
          ...input,
          bufferMin: input.bufferMin ?? 0,
          active: input.active ?? true,
        },
        select: visitTypeSelect,
      });
      return { result: row, entityId: row.id, metadata: row };
    },
  );
}

/** Changes apply to new bookings; existing visits keep their times. */
export function updateVisitType(
  visitTypeId: string,
  rawInput: z.input<typeof updateVisitTypeSchema>,
  context: AdminContext,
) {
  const input = updateVisitTypeSchema.parse(rawInput);
  if (input.active === false) assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "visit_type.updated", entity: "visit_types" },
    async (tx) => {
      const before = await tx.visitType.findUnique({
        where: { id: visitTypeId },
      });
      if (!before) throw notFound("Visit type");
      await assertSpecializationExists(tx, input.requiredSpecializationId);
      const row = await tx.visitType.update({
        where: { id: visitTypeId },
        data: input,
        select: visitTypeSelect,
      });
      return {
        result: row,
        entityId: visitTypeId,
        metadata: changesOf(before, input),
      };
    },
  );
}

export function deleteVisitType(visitTypeId: string, context: AdminContext) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "visit_type.deleted", entity: "visit_types" },
    async (tx) => {
      const row = await tx.visitType.findUnique({ where: { id: visitTypeId } });
      if (!row) throw notFound("Visit type");
      const appointments = await tx.appointment.count({
        where: { visitTypeId },
      });
      if (appointments > 0) throw inUse("visit type", appointments);
      await tx.visitType.delete({ where: { id: visitTypeId } });
      return {
        result: undefined,
        entityId: visitTypeId,
        metadata: { code: row.code },
      };
    },
  );
}

// -------------------------------------------------------- specializations

export const specializationSchema = z.object({ code }).strict();

export function listSpecializations() {
  return prisma.specialization.findMany({
    select: { id: true, code: true },
    orderBy: { code: "asc" },
  });
}

export function createSpecialization(
  rawInput: z.input<typeof specializationSchema>,
  context: AdminContext,
) {
  const input = specializationSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "specialization.created", entity: "specializations" },
    async (tx) => {
      const row = await tx.specialization.create({
        data: input,
        select: { id: true, code: true },
      });
      return { result: row, entityId: row.id, metadata: row };
    },
  );
}

export function updateSpecialization(
  specializationId: string,
  rawInput: z.input<typeof specializationSchema>,
  context: AdminContext,
) {
  const input = specializationSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "specialization.updated", entity: "specializations" },
    async (tx) => {
      const before = await tx.specialization.findUnique({
        where: { id: specializationId },
      });
      if (!before) throw notFound("Specialization");
      const row = await tx.specialization.update({
        where: { id: specializationId },
        data: input,
        select: { id: true, code: true },
      });
      return {
        result: row,
        entityId: specializationId,
        metadata: changesOf(before, input),
      };
    },
  );
}

/**
 * A specialization required by a visit type cannot be deleted; doctors
 * simply lose it.
 */
export function deleteSpecialization(
  specializationId: string,
  context: AdminContext,
) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "specialization.deleted", entity: "specializations" },
    async (tx) => {
      const row = await tx.specialization.findUnique({
        where: { id: specializationId },
      });
      if (!row) throw notFound("Specialization");
      const visitTypes = await tx.visitType.count({
        where: { requiredSpecializationId: specializationId },
      });
      if (visitTypes > 0) {
        throw new ApiError(
          409,
          "IN_USE",
          "A visit type requires this specialization.",
          { visitTypes },
        );
      }
      await tx.specialization.delete({ where: { id: specializationId } });
      return {
        result: undefined,
        entityId: specializationId,
        metadata: { code: row.code },
      };
    },
  );
}
