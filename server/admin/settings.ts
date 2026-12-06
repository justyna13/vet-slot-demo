/**
 * Clinic settings (`GET/PATCH /admin/settings`). The time zone is read-only:
 * working hours are wall-clock times in it, so changing it would silently
 * shift every schedule (it is set once, at deployment).
 */
import { z } from "zod";

import { settingsFields } from "../../lib/schemas/admin";
import { loadClinicSettings } from "../availability/load";
import { prisma } from "../db/prisma";
import { auditedWrite, changesOf, patchOf, type AdminContext } from "./shared";

export const updateSettingsSchema = patchOf(settingsFields);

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
