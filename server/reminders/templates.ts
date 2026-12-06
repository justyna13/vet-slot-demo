/**
 * Visit and vaccination e-mails. Content is limited to the clinic name,
 * date and time (plan 7.7: reminders may reach unverified addresses, so no
 * pet or medical details). A staff-created account that is not activated
 * yet gets a short note on how to activate it (FR-N1).
 */
import { ReminderKind } from "../../generated/prisma/enums";
import { getServerEnv } from "../../lib/env";
import enMessages from "../../messages/en.json";
import plMessages from "../../messages/pl.json";
import { appUrl, renderEmail } from "../email/layout";
import type { EmailMessage } from "../email/sender";

const emailMessages = { pl: plMessages.emails, en: enMessages.emails };

const KEYS: Record<
  ReminderKind,
  keyof (typeof emailMessages)["pl"]["reminders"]
> = {
  booking_confirmation: "bookingConfirmation",
  appointment_day_before: "appointmentDayBefore",
  reschedule: "reschedule",
  cancellation: "cancellation",
  vaccination_due: "vaccinationDue",
};

/** Where the main button leads: the visit list, or booking a new one. */
const ACTION_PATH: Record<ReminderKind, `/${string}`> = {
  booking_confirmation: "/account/appointments",
  appointment_day_before: "/account/appointments",
  reschedule: "/account/appointments",
  cancellation: "/book",
  vaccination_due: "/book",
};

export type ReminderContent = {
  kind: ReminderKind;
  to: string;
  clinicName: string;
  timezone: string;
  /** Visit start, or the vaccination due date (midnight UTC of that date). */
  at: Date;
  /**
   * Staff-created account without a password or Google sign-in yet: the
   * client cannot sign in, so the e-mail explains how to activate it.
   */
  activationPending?: boolean;
};

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? values[key] : match,
  );
}

export function renderReminder(
  content: ReminderContent,
  locale: "pl" | "en" = getServerEnv().NEXT_PUBLIC_DEFAULT_LOCALE,
): EmailMessage {
  const messages = emailMessages[locale];
  const template = messages.reminders[KEYS[content.kind]];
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
  // An account that cannot sign in yet gets the activation link instead of
  // a link into the account area.
  const activation =
    content.activationPending && content.kind !== ReminderKind.cancellation;
  const { html, text } = renderEmail(
    {
      heading: fill(template.heading, values),
      paragraphs: [fill(template.body, values)],
      action: activation
        ? undefined
        : { label: template.action, url: appUrl(ACTION_PATH[content.kind]) },
      notice: activation
        ? {
            title: messages.activation.title,
            text: messages.activation.text,
            action: {
              label: messages.activation.action,
              url: appUrl("/forgot-password"),
            },
          }
        : undefined,
      footer: fill(messages.layout.footer, values),
    },
    locale,
  );
  return {
    to: content.to,
    subject: fill(template.subject, values),
    text,
    html,
  };
}
