/**
 * Minimal reminder e-mails. Content is limited to the clinic name, date and
 * time (plan 7.7: reminders may reach unverified addresses, so no pet or
 * medical details). Richer HTML templates come in stage 8.
 */
import { ReminderKind } from "../../generated/prisma/enums";
import { getServerEnv } from "../../lib/env";
import enMessages from "../../messages/en.json";
import plMessages from "../../messages/pl.json";
import type { EmailMessage } from "../email/sender";

const reminderMessages = {
  pl: plMessages.emails.reminders,
  en: enMessages.emails.reminders,
};

const KEYS: Record<ReminderKind, keyof typeof reminderMessages.pl> = {
  booking_confirmation: "bookingConfirmation",
  appointment_day_before: "appointmentDayBefore",
  reschedule: "reschedule",
  cancellation: "cancellation",
  vaccination_due: "vaccinationDue",
};

export type ReminderContent = {
  kind: ReminderKind;
  to: string;
  clinicName: string;
  timezone: string;
  /** Visit start, or the vaccination due date (midnight UTC of that date). */
  at: Date;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? values[key] : match,
  );
}

export function renderReminder(
  content: ReminderContent,
  locale: "pl" | "en" = getServerEnv().NEXT_PUBLIC_DEFAULT_LOCALE,
): EmailMessage {
  const { subject, body } = reminderMessages[locale][KEYS[content.kind]];
  const intlLocale = locale === "pl" ? "pl-PL" : "en-GB";
  // A due date is a calendar date, so it is formatted in UTC, not shifted.
  const zone =
    content.kind === ReminderKind.vaccination_due ? "UTC" : content.timezone;
  const values = {
    clinic: content.clinicName,
    date: content.at.toLocaleDateString(intlLocale, {
      timeZone: zone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
    time: content.at.toLocaleTimeString(intlLocale, {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
  const text = fill(body, values);
  return {
    to: content.to,
    subject: fill(subject, values),
    text,
    html: `<p>${escapeHtml(text)}</p>`,
  };
}
