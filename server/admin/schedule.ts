/**
 * Admin CRUD for working hours, doctor time off and room blocks. Changes
 * affect availability at once (it is computed on every request). Visits
 * already booked are not moved: time off and room blocks report the
 * confirmed visits they overlap, so the UI can send staff to the calendar.
 */
import { z } from "zod";

import { AppointmentStatus } from "../../generated/prisma/enums";
import { assertNotDemoRestricted } from "../auth/demo";
import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import {
  formatHhmm,
  minutesToTimeOfDay,
  parseHhmm,
  timeOfDayToMinutes,
} from "../time/clinic-time";
import {
  auditedWrite,
  changesOf,
  id,
  instant,
  invalid,
  notFound,
  patchOf,
  type AdminContext,
  type Tx,
} from "./shared";

const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");
const reason = z.string().trim().min(1).max(200);

async function assertDoctorExists(tx: Tx, doctorId: string) {
  if (!(await tx.doctor.findUnique({ where: { id: doctorId } }))) {
    throw notFound("Doctor");
  }
}

async function assertRoomExists(tx: Tx, roomId: string) {
  if (!(await tx.room.findUnique({ where: { id: roomId } }))) {
    throw notFound("Room");
  }
}

// ---------------------------------------------------------- working hours

export const createWorkingHoursSchema = z
  .object({
    doctorId: id,
    /** ISO weekday: 1 = Monday ... 7 = Sunday. */
    weekday: z.number().int().min(1).max(7),
    startTime: timeOfDay,
    endTime: timeOfDay,
  })
  .strict();
export const updateWorkingHoursSchema = patchOf({
  weekday: createWorkingHoursSchema.shape.weekday,
  startTime: timeOfDay,
  endTime: timeOfDay,
});
export const workingHoursQuerySchema = z.object({ doctorId: id.optional() });

type WorkingHoursRow = {
  id: string;
  doctorId: string;
  weekday: number;
  startTime: Date;
  endTime: Date;
};

function toWorkingHoursDto(row: WorkingHoursRow) {
  return {
    id: row.id,
    doctorId: row.doctorId,
    weekday: row.weekday,
    startTime: formatHhmm(timeOfDayToMinutes(row.startTime)),
    endTime: formatHhmm(timeOfDayToMinutes(row.endTime)),
  };
}

/**
 * Intervals of one doctor and weekday must not overlap (the unique key
 * covers only the start). Touching intervals are fine: 08:00-12:00 and
 * 12:00-16:00 merge into one working interval.
 */
async function assertNoOverlap(
  tx: Tx,
  candidate: { doctorId: string; weekday: number; start: number; end: number },
  exceptId?: string,
) {
  if (candidate.end <= candidate.start) {
    throw invalid("endTime", "The end must be after the start.");
  }
  const siblings = await tx.workingHours.findMany({
    where: {
      doctorId: candidate.doctorId,
      weekday: candidate.weekday,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
  const conflicts = siblings.filter(
    (row) =>
      timeOfDayToMinutes(row.startTime) < candidate.end &&
      candidate.start < timeOfDayToMinutes(row.endTime),
  );
  if (conflicts.length > 0) {
    throw new ApiError(
      409,
      "CONFLICTS_PRESENT",
      "The hours overlap another interval of the same day.",
      { conflicts: conflicts.map(toWorkingHoursDto) },
    );
  }
}

export async function listWorkingHours(
  query: z.input<typeof workingHoursQuerySchema> = {},
) {
  const { doctorId } = workingHoursQuerySchema.parse(query);
  const rows = await prisma.workingHours.findMany({
    where: doctorId ? { doctorId } : {},
    orderBy: [{ doctorId: "asc" }, { weekday: "asc" }, { startTime: "asc" }],
  });
  return rows.map(toWorkingHoursDto);
}

export function createWorkingHours(
  rawInput: z.input<typeof createWorkingHoursSchema>,
  context: AdminContext,
) {
  const input = createWorkingHoursSchema.parse(rawInput);
  const start = parseHhmm(input.startTime);
  const end = parseHhmm(input.endTime);
  return auditedWrite(
    context,
    { action: "working_hours.created", entity: "working_hours" },
    async (tx) => {
      await assertDoctorExists(tx, input.doctorId);
      await assertNoOverlap(tx, { ...input, start, end });
      const row = await tx.workingHours.create({
        data: {
          doctorId: input.doctorId,
          weekday: input.weekday,
          startTime: minutesToTimeOfDay(start),
          endTime: minutesToTimeOfDay(end),
        },
      });
      const result = toWorkingHoursDto(row);
      return { result, entityId: row.id, metadata: result };
    },
  );
}

export function updateWorkingHours(
  workingHoursId: string,
  rawInput: z.input<typeof updateWorkingHoursSchema>,
  context: AdminContext,
) {
  const input = updateWorkingHoursSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "working_hours.updated", entity: "working_hours" },
    async (tx) => {
      const current = await tx.workingHours.findUnique({
        where: { id: workingHoursId },
      });
      if (!current) throw notFound("Working hours");
      const before = toWorkingHoursDto(current);
      const next = { ...before, ...input };
      const start = parseHhmm(next.startTime);
      const end = parseHhmm(next.endTime);
      await assertNoOverlap(
        tx,
        { doctorId: current.doctorId, weekday: next.weekday, start, end },
        workingHoursId,
      );
      const row = await tx.workingHours.update({
        where: { id: workingHoursId },
        data: {
          weekday: next.weekday,
          startTime: minutesToTimeOfDay(start),
          endTime: minutesToTimeOfDay(end),
        },
      });
      return {
        result: toWorkingHoursDto(row),
        entityId: workingHoursId,
        metadata: changesOf(before, input),
      };
    },
  );
}

export function deleteWorkingHours(
  workingHoursId: string,
  context: AdminContext,
) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "working_hours.deleted", entity: "working_hours" },
    async (tx) => {
      const row = await tx.workingHours.findUnique({
        where: { id: workingHoursId },
      });
      if (!row) throw notFound("Working hours");
      await tx.workingHours.delete({ where: { id: workingHoursId } });
      return {
        result: undefined,
        entityId: workingHoursId,
        metadata: toWorkingHoursDto(row),
      };
    },
  );
}

// ------------------------------------------- time off and room blocks

const rangeQuery = {
  /** Only entries that end after this instant. */
  from: z.iso.datetime({ offset: true }).optional(),
  /** Only entries that start before this instant. */
  to: z.iso.datetime({ offset: true }).optional(),
};
const MAX_LIST = 500;

function rangeWhere(query: { from?: string; to?: string }) {
  return {
    ...(query.from ? { endsAt: { gt: new Date(query.from) } } : {}),
    ...(query.to ? { startsAt: { lt: new Date(query.to) } } : {}),
  };
}

function assertRange(startsAt: Date, endsAt: Date) {
  if (endsAt <= startsAt) {
    throw invalid("endsAt", "The end must be after the start.");
  }
}

type RangeRow = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
};

const rangeDto = (row: RangeRow) => ({
  id: row.id,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  reason: row.reason,
});

/** Confirmed visits whose occupied time overlaps the range. */
async function affectedAppointments(
  tx: Tx,
  where: { doctorId: string } | { roomId: string },
  startsAt: Date,
  endsAt: Date,
) {
  const rows = await tx.appointment.findMany({
    where: {
      ...where,
      status: AppointmentStatus.confirmed,
      startsAt: { lt: endsAt },
      occupiedUntil: { gt: startsAt },
    },
    select: { id: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
  }));
}

// --- time off

export const createTimeOffSchema = z
  .object({ doctorId: id, startsAt: instant, endsAt: instant, reason })
  .strict();
export const updateTimeOffSchema = patchOf({
  startsAt: instant,
  endsAt: instant,
  reason,
});
export const timeOffQuerySchema = z.object({
  doctorId: id.optional(),
  ...rangeQuery,
});

const timeOffDto = (row: RangeRow & { doctorId: string }) => ({
  ...rangeDto(row),
  doctorId: row.doctorId,
});

export async function listTimeOff(
  query: z.input<typeof timeOffQuerySchema> = {},
) {
  const input = timeOffQuerySchema.parse(query);
  const rows = await prisma.doctorTimeOff.findMany({
    where: {
      ...(input.doctorId ? { doctorId: input.doctorId } : {}),
      ...rangeWhere(input),
    },
    orderBy: { startsAt: "asc" },
    take: MAX_LIST,
  });
  return rows.map(timeOffDto);
}

export function createTimeOff(
  rawInput: z.input<typeof createTimeOffSchema>,
  context: AdminContext,
) {
  const input = createTimeOffSchema.parse(rawInput);
  assertRange(input.startsAt, input.endsAt);
  return auditedWrite(
    context,
    { action: "time_off.created", entity: "doctor_time_off" },
    async (tx) => {
      await assertDoctorExists(tx, input.doctorId);
      const row = await tx.doctorTimeOff.create({ data: input });
      const dto = timeOffDto(row);
      return {
        result: {
          ...dto,
          affectedAppointments: await affectedAppointments(
            tx,
            { doctorId: row.doctorId },
            row.startsAt,
            row.endsAt,
          ),
        },
        entityId: row.id,
        metadata: dto,
      };
    },
  );
}

export function updateTimeOff(
  timeOffId: string,
  rawInput: z.input<typeof updateTimeOffSchema>,
  context: AdminContext,
) {
  const input = updateTimeOffSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "time_off.updated", entity: "doctor_time_off" },
    async (tx) => {
      const before = await tx.doctorTimeOff.findUnique({
        where: { id: timeOffId },
      });
      if (!before) throw notFound("Time off");
      assertRange(
        input.startsAt ?? before.startsAt,
        input.endsAt ?? before.endsAt,
      );
      const row = await tx.doctorTimeOff.update({
        where: { id: timeOffId },
        data: input,
      });
      return {
        result: {
          ...timeOffDto(row),
          affectedAppointments: await affectedAppointments(
            tx,
            { doctorId: row.doctorId },
            row.startsAt,
            row.endsAt,
          ),
        },
        entityId: timeOffId,
        metadata: changesOf(before, input),
      };
    },
  );
}

export function deleteTimeOff(timeOffId: string, context: AdminContext) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "time_off.deleted", entity: "doctor_time_off" },
    async (tx) => {
      const row = await tx.doctorTimeOff.findUnique({
        where: { id: timeOffId },
      });
      if (!row) throw notFound("Time off");
      await tx.doctorTimeOff.delete({ where: { id: timeOffId } });
      return {
        result: undefined,
        entityId: timeOffId,
        metadata: timeOffDto(row),
      };
    },
  );
}

// --- room blocks

export const createRoomBlockSchema = z
  .object({ roomId: id, startsAt: instant, endsAt: instant, reason })
  .strict();
export const updateRoomBlockSchema = updateTimeOffSchema;
export const roomBlockQuerySchema = z.object({
  roomId: id.optional(),
  ...rangeQuery,
});

const roomBlockDto = (row: RangeRow & { roomId: string }) => ({
  ...rangeDto(row),
  roomId: row.roomId,
});

export async function listRoomBlocks(
  query: z.input<typeof roomBlockQuerySchema> = {},
) {
  const input = roomBlockQuerySchema.parse(query);
  const rows = await prisma.roomBlock.findMany({
    where: {
      ...(input.roomId ? { roomId: input.roomId } : {}),
      ...rangeWhere(input),
    },
    orderBy: { startsAt: "asc" },
    take: MAX_LIST,
  });
  return rows.map(roomBlockDto);
}

export function createRoomBlock(
  rawInput: z.input<typeof createRoomBlockSchema>,
  context: AdminContext,
) {
  const input = createRoomBlockSchema.parse(rawInput);
  assertRange(input.startsAt, input.endsAt);
  return auditedWrite(
    context,
    { action: "room_block.created", entity: "room_blocks" },
    async (tx) => {
      await assertRoomExists(tx, input.roomId);
      const row = await tx.roomBlock.create({ data: input });
      const dto = roomBlockDto(row);
      return {
        result: {
          ...dto,
          affectedAppointments: await affectedAppointments(
            tx,
            { roomId: row.roomId },
            row.startsAt,
            row.endsAt,
          ),
        },
        entityId: row.id,
        metadata: dto,
      };
    },
  );
}

export function updateRoomBlock(
  roomBlockId: string,
  rawInput: z.input<typeof updateRoomBlockSchema>,
  context: AdminContext,
) {
  const input = updateRoomBlockSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "room_block.updated", entity: "room_blocks" },
    async (tx) => {
      const before = await tx.roomBlock.findUnique({
        where: { id: roomBlockId },
      });
      if (!before) throw notFound("Room block");
      assertRange(
        input.startsAt ?? before.startsAt,
        input.endsAt ?? before.endsAt,
      );
      const row = await tx.roomBlock.update({
        where: { id: roomBlockId },
        data: input,
      });
      return {
        result: {
          ...roomBlockDto(row),
          affectedAppointments: await affectedAppointments(
            tx,
            { roomId: row.roomId },
            row.startsAt,
            row.endsAt,
          ),
        },
        entityId: roomBlockId,
        metadata: changesOf(before, input),
      };
    },
  );
}

export function deleteRoomBlock(roomBlockId: string, context: AdminContext) {
  assertNotDemoRestricted(context.actor.userId);
  return auditedWrite(
    context,
    { action: "room_block.deleted", entity: "room_blocks" },
    async (tx) => {
      const row = await tx.roomBlock.findUnique({ where: { id: roomBlockId } });
      if (!row) throw notFound("Room block");
      await tx.roomBlock.delete({ where: { id: roomBlockId } });
      return {
        result: undefined,
        entityId: roomBlockId,
        metadata: roomBlockDto(row),
      };
    },
  );
}
