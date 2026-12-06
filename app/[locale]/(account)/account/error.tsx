"use client";

import { useEffect } from "react";

import { ErrorState } from "@/components/states/error-state";

export default function AccountError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <ErrorState onRetry={retry} />;
}
