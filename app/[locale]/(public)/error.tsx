"use client";

import { useEffect } from "react";

import { ErrorState } from "@/components/states/error-state";

export default function PublicError({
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
    <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
      <ErrorState onRetry={retry} />
    </div>
  );
}
