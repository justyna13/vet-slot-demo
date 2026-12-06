import { createTransport } from "nodemailer";

import { getServerEnv } from "../../lib/env";
import { logger } from "../logger";
import enMessages from "../../messages/en.json";
import plMessages from "../../messages/pl.json";
import { renderEmail } from "./layout";

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type AuthEmailKind = "resetPassword" | "verifyEmail";

const emailMessages = { pl: plMessages.emails, en: enMessages.emails };

/**
 * In tests without SMTP, messages are kept in memory so that integration
 * tests can read links (e.g. password reset) without a mail server.
 */
export const testOutbox: EmailMessage[] = [];

/**
 * Reserved names that can never receive mail (RFC 2606, RFC 6761, RFC 6762).
 * The demo accounts use `@vetslot.local`.
 */
const UNDELIVERABLE_DOMAIN =
  /(?:\.(?:local|test|example|invalid|localhost)|(?:^|\.)example\.(?:com|net|org))$/i;

export function isUndeliverableAddress(address: string) {
  const domain = address.split("@").pop() ?? "";
  return UNDELIVERABLE_DOMAIN.test(domain);
}

export async function sendEmail(message: EmailMessage) {
  const { EMAIL_FROM, SMTP_URL, NODE_ENV } = getServerEnv();

  if (NODE_ENV === "test" && !SMTP_URL) {
    testOutbox.push(message);
    return;
  }

  // In production the provider would bounce these (seed and demo accounts),
  // costing quota and sender reputation. Locally Mailpit still shows them.
  if (NODE_ENV === "production" && isUndeliverableAddress(message.to)) {
    logger.info(
      { subject: message.subject },
      "E-mail to a reserved domain skipped",
    );
    return;
  }

  if (!EMAIL_FROM || !SMTP_URL) {
    throw new Error(
      "EMAIL_FROM and SMTP_URL must be configured to send email.",
    );
  }

  const transporter = createTransport(SMTP_URL);

  await transporter.sendMail({
    from: EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

/** Password reset and e-mail verification, on the shared layout. */
export function createAuthEmail(kind: AuthEmailKind, url: string) {
  const locale = getServerEnv().NEXT_PUBLIC_DEFAULT_LOCALE;
  const messages = emailMessages[locale];
  const { subject, heading, intro, action } = messages[kind];
  const { html, text } = renderEmail(
    {
      heading,
      paragraphs: [intro, messages.layout.ignore],
      action: { label: action, url },
      fallbackLabel: messages.layout.fallback,
      footer: messages.layout.authFooter,
    },
    locale,
  );
  return { subject, text, html };
}
