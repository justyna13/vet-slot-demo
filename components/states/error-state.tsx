"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ErrorStateProps = {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
};

/** A failed load with an optional retry; announced to screen readers. */
export function ErrorState({
  title,
  description,
  onRetry,
  className,
}: ErrorStateProps) {
  const t = useTranslations("common");

  return (
    <div
      className={cn(
        "border-destructive/40 flex flex-col items-center gap-3 rounded-xl border px-6 py-12 text-center",
        className,
      )}
      role="alert"
    >
      <AlertTriangle aria-hidden className="text-destructive size-8" />
      <h2 className="text-lg font-semibold">{title ?? t("errorTitle")}</h2>
      <p className="text-muted-foreground max-w-md text-sm">
        {description ?? t("errorDescription")}
      </p>
      {onRetry && (
        <Button className="mt-2" onClick={onRetry} variant="outline">
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
