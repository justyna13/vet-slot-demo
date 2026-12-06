"use client";

import { NextIntlClientProvider } from "next-intl";
import { useEffect } from "react";

import { ErrorState } from "@/components/states/error-state";
import { routing } from "@/i18n/routing";
import messages from "@/messages/pl.json";

import "./globals.css";

/**
 * Last-resort boundary for errors in the root layout itself (NFR-8). It
 * replaces that layout, so it renders its own document and its own
 * translations provider; the only locale is `pl`, so its messages are
 * imported directly.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang={routing.defaultLocale}>
      <body className="bg-background text-foreground min-h-screen antialiased">
        <title>{messages.common.appName}</title>
        <NextIntlClientProvider
          locale={routing.defaultLocale}
          messages={{ common: messages.common }}
        >
          <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
            <ErrorState onRetry={retry} />
          </main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
