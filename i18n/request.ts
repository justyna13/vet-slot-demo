import * as rootParams from "next/root-params";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { getRequestConfig } from "next-intl/server";

import { routing } from "./routing";

/**
 * The `[locale]` root param. Next.js throws when root params are read
 * inside a Server Action, which also happens when an action that sets
 * cookies re-renders the current page; those requests fall back to the
 * locale the proxy put on the request headers.
 */
async function resolveLocale(requestLocale: Promise<string | undefined>) {
  try {
    return await rootParams.locale();
  } catch {
    return requestLocale;
  }
}

export default getRequestConfig(async ({ locale, requestLocale }) => {
  if (!locale) {
    const resolved = await resolveLocale(requestLocale);

    if (hasLocale(routing.locales, resolved)) {
      locale = resolved;
    } else {
      notFound();
    }
  }

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
    timeZone: "Europe/Warsaw",
  };
});
