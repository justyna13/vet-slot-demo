import { prisma } from "../db/prisma";
import { ApiError } from "../http/errors";
import { computeSlots, type Audience } from "./compute";
import {
  loadAvailabilityContext,
  type AvailabilityQuery,
  type Db,
} from "./load";

export type AvailabilitySlotDto = {
  startsAt: string;
  endsAt: string;
  doctors: { id: string; displayName: string }[];
};

export type AvailabilityOptions = {
  audience: Audience;
  /**
   * Required for clients: the pet and the excluded appointment must belong
   * to this client profile.
   */
  clientId?: string;
  now?: Date;
  db?: Db;
};

/** Plan 7.2: bookable slots of one clinic-local date for a visit type. */
export async function getAvailability(
  query: AvailabilityQuery,
  options: AvailabilityOptions,
): Promise<AvailabilitySlotDto[]> {
  const db = options.db ?? prisma;

  if (query.petId) {
    const pet = await db.pet.findFirst({
      where: {
        id: query.petId,
        deletedAt: null,
        ...(options.audience === "client"
          ? { clientId: options.clientId ?? "" }
          : {}),
      },
      select: { id: true },
    });
    if (!pet) throw new ApiError(404, "NOT_FOUND", "Pet not found.");
  }

  if (query.excludeAppointmentId && options.audience === "client") {
    const own = await db.appointment.findFirst({
      where: {
        id: query.excludeAppointmentId,
        clientId: options.clientId ?? "",
      },
      select: { id: true },
    });
    if (!own) throw new ApiError(404, "NOT_FOUND", "Appointment not found.");
  }

  const context = await loadAvailabilityContext(db, query);
  const slots = computeSlots(context, {
    audience: options.audience,
    now: (options.now ?? new Date()).getTime(),
  });

  return slots.map((slot) => ({
    startsAt: new Date(slot.startsAt).toISOString(),
    endsAt: new Date(slot.endsAt).toISOString(),
    doctors: slot.doctors,
  }));
}

export type { Audience } from "./compute";
