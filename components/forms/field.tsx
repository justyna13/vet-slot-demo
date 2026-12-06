import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";

type ControlProps = {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby"?: string;
};

type FieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  /** Renders the control with the id and ARIA links to hint and error. */
  children: (control: ControlProps) => ReactNode;
};

/** Label, control, hint and error message, wired for screen readers. */
export function Field({
  id,
  label,
  hint,
  error,
  optional,
  children,
}: FieldProps) {
  const t = useTranslations("account");
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {optional && (
          <span className="text-muted-foreground font-normal">
            ({t("optional")})
          </span>
        )}
      </Label>
      {children({
        id,
        "aria-invalid": !!error,
        "aria-describedby": describedBy,
      })}
      {hint && (
        <p className="text-muted-foreground text-sm" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="text-destructive text-sm font-medium" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Native select styled like `Input`; native for keyboard and mobile pickers. */
export const selectClassName =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive h-9 w-full rounded-md border px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px]";
