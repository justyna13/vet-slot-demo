"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type ConfirmDialogProps = {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  /** Label of the button that closes the dialog; defaults to "Anuluj". */
  dismissLabel?: string;
  /**
   * Resolves to an error message to show (text, or text with a link), or
   * nothing to close the dialog.
   */
  onConfirm: () => Promise<ReactNode | void>;
  /** Extra content between the description and the buttons, e.g. a field. */
  children?: ReactNode;
  /** e.g. until a required field is filled in. */
  confirmDisabled?: boolean;
  /** Styling of the confirm button; irreversible actions are destructive. */
  confirmVariant?: "destructive" | "default";
};

/**
 * Confirmation for irreversible actions. The confirm button stays in the
 * dialog until the request finishes, and a failure is shown inside it.
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  dismissLabel,
  onConfirm,
  children,
  confirmDisabled = false,
  confirmVariant = "destructive",
}: ConfirmDialogProps) {
  const t = useTranslations("account");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ReactNode>(null);

  const confirm = async () => {
    setPending(true);
    setError(null);
    const message = await onConfirm();
    setPending(false);
    if (message) setError(message);
    else setOpen(false);
  };

  return (
    <AlertDialog
      onOpenChange={(next) => {
        if (!pending) {
          setOpen(next);
          setError(null);
        }
      }}
      open={open}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {error && (
          <div className="text-destructive text-sm font-medium" role="alert">
            {error}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>
            {dismissLabel ?? t("cancel")}
          </AlertDialogCancel>
          <Button
            disabled={pending || confirmDisabled}
            onClick={confirm}
            variant={confirmVariant}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
