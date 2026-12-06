"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";

/** A drop that changed time and/or column, waiting for confirmation. */
export type PendingMove = {
  visit: {
    id: string;
    version: number;
    startsAt: string;
    endsAt: string;
    petName: string;
    visitType: string;
  };
  /** Column the visit came from and lands in (doctor or room). */
  from: { name: string };
  to: { id: string; name: string; startsAt: string; endsAt: string };
  groupBy: "doctor" | "room";
};

type MoveDialogProps = {
  move: PendingMove | null;
  onClose: () => void;
};

/**
 * Confirms a drag-and-drop move, showing the old and new time and column.
 * Nothing changes on screen before the server accepts (no optimistic
 * update); on any error the calendar is refetched and the error stays here.
 */
export function MoveDialog({ move, onClose }: MoveDialogProps) {
  const t = useTranslations("staffCalendar");
  const format = useFormatter();
  const queryClient = useQueryClient();
  const apiErrorMessage = useApiErrorMessage();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["staff-calendar"] }),
      queryClient.invalidateQueries({ queryKey: ["availability"] }),
    ]);

  const close = () => {
    setError("");
    onClose();
  };

  const confirm = async () => {
    if (!move) return;
    setPending(true);
    setError("");
    try {
      await api.patch(`/staff/appointments/${move.visit.id}`, {
        body: {
          startsAt: move.to.startsAt,
          [move.groupBy === "doctor" ? "doctorId" : "roomId"]: move.to.id,
          version: move.visit.version,
        },
      });
    } catch (caught) {
      setPending(false);
      setError(apiErrorMessage(caught));
      await refresh();
      return;
    }
    setPending(false);
    toast.success(t("moved"));
    close();
    await refresh();
  };

  const when = (startsAt: string, endsAt: string) =>
    `${format.dateTime(new Date(startsAt), {
      weekday: "long",
      day: "numeric",
      month: "long",
    })}, ${format.dateTimeRange(new Date(startsAt), new Date(endsAt), {
      hour: "2-digit",
      minute: "2-digit",
    })}`;

  return (
    <AlertDialog
      onOpenChange={(open) => !open && !pending && close()}
      open={!!move}
    >
      <AlertDialogContent>
        {move && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("moveTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("moveText", {
                  pet: move.visit.petName,
                  type: move.visit.visitType,
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <dl className="space-y-1 text-sm">
              <div className="bg-muted/60 rounded-md px-3 py-2">
                <dt className="text-muted-foreground">{t("moveFrom")}</dt>
                <dd>
                  {when(move.visit.startsAt, move.visit.endsAt)}
                  <span className="block">{move.from.name}</span>
                </dd>
              </div>
              <ArrowDown
                aria-hidden
                className="text-muted-foreground mx-auto size-4"
              />
              <div className="border-primary bg-primary/10 rounded-md border px-3 py-2">
                <dt className="text-muted-foreground">{t("moveTo")}</dt>
                <dd className="font-medium">
                  {when(move.to.startsAt, move.to.endsAt)}
                  <span className="block">{move.to.name}</span>
                </dd>
              </div>
            </dl>
            {error && (
              <p className="text-destructive text-sm font-medium" role="alert">
                {error}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={pending}>
                {t("moveCancel")}
              </AlertDialogCancel>
              <Button disabled={pending || !!error} onClick={confirm}>
                {pending ? t("moving") : t("moveConfirm")}
              </Button>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
