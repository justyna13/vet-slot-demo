import { z } from "zod";

import { getClinicInfo, listActiveVisitTypes } from "../../catalog";
import { endpoint } from "../endpoint";

const publicRead = { name: "public-read", windowSeconds: 60, max: 120 };

export const getClinic = endpoint({
  method: "GET",
  path: "/clinic",
  summary: "Clinic name, time zone and opening hours",
  tag: "Public",
  auth: "public",
  rateLimit: publicRead,
  response: z.object({
    name: z.string(),
    timezone: z.string(),
    openingHours: z.array(
      z.object({
        weekday: z.number().int().min(1).max(7),
        opensAt: z.string(),
        closesAt: z.string(),
      }),
    ),
  }),
  handler: () => getClinicInfo(),
});

export const listVisitTypes = endpoint({
  method: "GET",
  path: "/visit-types",
  summary: "Active visit types (display names come from i18n keys by code)",
  tag: "Public",
  auth: "public",
  rateLimit: publicRead,
  response: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      durationMin: z.number().int(),
      priceCents: z.number().int(),
    }),
  ),
  handler: () => listActiveVisitTypes(),
});
