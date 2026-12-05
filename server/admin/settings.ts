/**
 * Clinic settings (`GET/PATCH /admin/settings`). The time zone is read-only:
 * working hours are wall-clock times in it, so changing it would silently
 * shift every schedule (it is set once, at deployment).
 */
import { z } from "zod";

import { assertNotDemoRestricted } from "../auth/demo";
import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import { auditedWrite, changesOf, patchOf, type AdminContext } from "./shared";

/** Steps that divide an hour, so the slot grid lines up with full hours. */
const SLOT_STEPS = [5, 10, 15, 20, 30, 60];

export const updateSettingsSchema = patchOf({
  name: z.string().trim().min(1).max(100),
  slotStepMin: z
    .number()
    .int()
    .refine((v) => SLOT_STEPS.includes(v), {
      message: `One of ${SLOT_STEPS.join(", ")}`,
    }),
  cancellationWindowH: z.number().int().min(0).max(168),
  bookingHorizonDays: z.number().int().min(1).max(365),
  minNoticeMin: z.number().int().min(0).max(10_080),
  maxActiveAppointments: z.number().int().min(1).max(50),
});

type SettingsRow = Awaited<ReturnType<typeof loadClinicSettings>>;

function toSettingsDto(row: SettingsRow) {
  return {
    name: row.name,
    timezone: row.timezone,
    slotStepMin: row.slotStepMin,
    cancellationWindowH: row.cancellationWindowH,
    bookingHorizonDays: row.bookingHorizonDays,
    minNoticeMin: row.minNoticeMin,
    maxActiveAppointments: row.maxActiveAppointments,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getSettings() {
  return toSettingsDto(await loadClinicSettings(prisma));
}

export function updateSettings(
  rawInput: z.input<typeof updateSettingsSchema>,
  context: AdminContext,
) {
  assertNotDemoRestricted(context.actor.userId);
  const input = updateSettingsSchema.parse(rawInput);
  return auditedWrite(
    context,
    { action: "settings.updated", entity: "clinic_settings" },
    async (tx) => {
      const before = await loadClinicSettings(tx);
      const row = await tx.clinicSettings.update({
        where: { id: before.id },
        data: input,
      });
      return {
        result: toSettingsDto(row),
        entityId: row.id,
        metadata: changesOf(before, input),
      };
    },
  );
}
