"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { z } from "zod";

import { Toaster } from "@/components/ui/sonner";
import { ApiClientError } from "@/lib/api-client";

// Zod probes `new Function()` to compile object parsers; the CSP forbids
// eval, so the probe only produces a violation report. Skip it.
z.config({ jitless: true });

function shouldRetry(failureCount: number, error: unknown) {
  // A 4xx answer will not change on retry; network and 5xx errors might.
  if (
    error instanceof ApiClientError &&
    error.status >= 400 &&
    error.status < 500
  ) {
    return false;
  }
  return failureCount < 2;
}

/** Client-side providers: TanStack Query for live data and toasts. */
export function Providers({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: shouldRetry },
          mutations: { retry: false },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster
        position="top-center"
        richColors
        closeButton
        containerAriaLabel={t("notifications")}
        toastOptions={{ closeButtonAriaLabel: t("close") }}
      />
    </QueryClientProvider>
  );
}
