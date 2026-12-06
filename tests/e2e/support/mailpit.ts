import { expect } from "@playwright/test";

/** Mailpit's HTTP API (docker-compose service `mailpit`). */
const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://localhost:8025";

type MessageSummary = {
  ID: string;
  Subject: string;
  To: { Address: string }[];
  Created: string;
};

type Message = MessageSummary & { Text: string; HTML: string };

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${MAILPIT_URL}${path}`);
  if (!response.ok) {
    throw new Error(`Mailpit ${path} answered ${response.status}.`);
  }
  return (await response.json()) as T;
}

/**
 * Waits for the newest e-mail to `to` (and with `subject`, if given). Use a
 * unique address per test so parallel tests do not see each other's mail.
 */
export async function waitForEmail(
  to: string,
  { subject, timeout = 15_000 }: { subject?: string; timeout?: number } = {},
): Promise<Message> {
  const query = encodeURIComponent(
    `to:"${to}"${subject ? ` subject:"${subject}"` : ""}`,
  );
  let found: MessageSummary | undefined;

  await expect
    .poll(
      async () => {
        const result = await getJson<{ messages: MessageSummary[] }>(
          `/api/v1/search?query=${query}&limit=1`,
        );
        found = result.messages[0];
        return found?.ID;
      },
      { timeout, message: `No e-mail to ${to} arrived.` },
    )
    .toBeTruthy();

  return getJson<Message>(`/api/v1/message/${found!.ID}`);
}

/** The first link in the e-mail whose URL contains `fragment`. */
export function findLink(message: Message, fragment: string): string {
  const links = [
    ...message.HTML.matchAll(/href="([^"]+)"/g),
    ...message.Text.matchAll(/(https?:\/\/\S+)/g),
  ].map(([, url]) => url.replaceAll("&amp;", "&"));
  const link = links.find((url) => url.includes(fragment));
  if (!link) {
    throw new Error(
      `No link containing "${fragment}" in "${message.Subject}".`,
    );
  }
  return link;
}

/** A unique address for one test run, e.g. `register-1733480000000-ab12@…`. */
export function uniqueEmail(prefix: string) {
  const random = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now()}-${random}@e2e.vetslot.local`;
}
