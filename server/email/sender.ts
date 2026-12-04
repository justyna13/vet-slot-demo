import { createTransport } from "nodemailer";

import { getServerEnv } from "../../lib/env";
import enMessages from "../../messages/en.json";
import plMessages from "../../messages/pl.json";

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type AuthEmailKind = "resetPassword" | "verifyEmail";

const emailMessages = { pl: plMessages.emails, en: enMessages.emails };

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * In tests without SMTP, messages are kept in memory so that integration
 * tests can read links (e.g. password reset) without a mail server.
 */
export const testOutbox: EmailMessage[] = [];

export async function sendEmail(message: EmailMessage) {
  const { EMAIL_FROM, SMTP_URL, NODE_ENV } = getServerEnv();

  if (NODE_ENV === "test" && !SMTP_URL) {
    testOutbox.push(message);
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

export function createAuthEmail(kind: AuthEmailKind, url: string) {
  const locale = getServerEnv().NEXT_PUBLIC_DEFAULT_LOCALE;
  const { subject, intro, action } = emailMessages[locale][kind];
  const safeUrl = escapeHtml(url);

  return {
    subject,
    text: `${intro}\n\n${action}: ${url}`,
    html: `<p>${escapeHtml(intro)}</p><p><a href="${safeUrl}">${escapeHtml(action)}</a></p>`,
  };
}
