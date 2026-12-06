/**
 * Internal endpoints (plan section 8, "Internal"), called by a scheduler
 * with a bearer secret instead of a session. Unset secrets reject every
 * call.
 */
import { z } from "zod";

import { isDemoMode } from "../../auth/demo";
import { resetDemoData } from "../../demo/reset";
import { sendDueReminders } from "../../reminders/send";
import { endpoint } from "../endpoint";

const reminderCron = {
  path: "/internal/cron/reminders",
  tag: "Internal",
  auth: "secret",
  secret: "CRON_SECRET",
  rateLimit: { name: "cron-reminders", windowSeconds: 60, max: 10 },
  response: z.object({
    sent: z.number().int(),
    retried: z.number().int(),
    failed: z.number().int(),
    skipped: z.number().int(),
  }),
  handler: () => sendDueReminders(),
} as const;

/** Called every 15 minutes by the scheduled GitHub Actions workflow. */
export const runReminderCron = endpoint({
  ...reminderCron,
  method: "POST",
  summary: "Send due reminders (idempotent; overlapping runs are safe)",
});

/**
 * The same for schedulers that can only send `GET` with the bearer secret
 * (Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`).
 */
export const runReminderCronGet = endpoint({
  ...reminderCron,
  method: "GET",
  summary: "Send due reminders; GET variant for Vercel Cron",
});

export const resetDemo = endpoint({
  method: "POST",
  path: "/internal/demo/reset",
  summary: "Replace all data with the demo seed (only when DEMO_MODE=true)",
  tag: "Internal",
  auth: "secret",
  secret: "DEMO_RESET_SECRET",
  enabled: isDemoMode,
  rateLimit: { name: "demo-reset", windowSeconds: 3600, max: 6 },
  response: z.object({ tables: z.number().int() }),
  handler: () => resetDemoData(),
});
