"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

type CheckboxFieldProps = {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/** A labelled checkbox with an optional hint below the label. */
export function CheckboxField({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: CheckboxFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex items-start gap-3">
      <Checkbox
        aria-describedby={hintId}
        checked={checked}
        className="mt-0.5"
        id={id}
        onCheckedChange={(value) => onCheckedChange(value === true)}
      />
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <p className="text-muted-foreground text-sm" id={hintId}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
