"use client";

import { Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { forwardRef, type ComponentProps } from "react";

import { Button } from "@/components/ui/button";

type EditTriggerProps = ComponentProps<typeof Button> & {
  /** Name of the edited row; without it the trigger is an "Add" button. */
  name?: string;
  addLabel: string;
};

/** "Add ..." button, or an icon button "Edit: <name>" in a table row. */
export const EditTrigger = forwardRef<HTMLButtonElement, EditTriggerProps>(
  function EditTrigger({ name, addLabel, ...props }, ref) {
    const t = useTranslations("admin.common");
    if (name === undefined) {
      return (
        <Button ref={ref} {...props}>
          <Plus aria-hidden className="size-4" />
          {addLabel}
        </Button>
      );
    }
    return (
      <Button
        aria-label={t("editNamed", { name })}
        ref={ref}
        size="icon"
        title={t("edit")}
        variant="ghost"
        {...props}
      >
        <Pencil aria-hidden className="size-4" />
      </Button>
    );
  },
);
