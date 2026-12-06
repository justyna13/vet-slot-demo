"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CalendarX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";

type CancelAppointmentButtonProps = {
  appointment: { id: string; version: number };
  /** e.g. "Szczepienie (Burek), pt 12 grudnia, 10:30" */
  summary: string;
};

export function CancelAppointmentButton({
  appointment,
  summary,
}: CancelAppointmentButtonProps) {
  const t = useTranslations("appointments");
  const router = useRouter();
  const queryClient = useQueryClient();
  const apiErrorMessage = useApiErrorMessage();
  const reasonId = useId();
  const [reason, setReason] = useState("");

  const cancel = async () => {
    try {
      await api.post(`/appointments/${appointment.id}/cancel`, {
        // The API rejects an empty reason; leave it out instead.
        body: {
          reason: reason.trim() || undefined,
          version: appointment.version,
        },
      });
    } catch (error) {
      router.refresh();
      return apiErrorMessage(error);
    }
    toast.success(t("cancelled"));
    setReason("");
    await queryClient.invalidateQueries({ queryKey: ["availability"] });
    router.refresh();
  };

  return (
    <ConfirmDialog
      confirmLabel={t("cancelConfirm")}
      description={t("cancelText", { summary })}
      dismissLabel={t("keepVisit")}
      onConfirm={cancel}
      title={t("cancelTitle")}
      trigger={
        <Button variant="outline">
          <CalendarX aria-hidden className="size-4" />
          {t("cancelVisit")}
        </Button>
      }
    >
      <div className="space-y-2">
        <Label htmlFor={reasonId}>
          {t("cancelReasonLabel")}{" "}
          <span className="text-muted-foreground font-normal">
            ({t("optional")})
          </span>
        </Label>
        <Textarea
          id={reasonId}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          rows={3}
          value={reason}
        />
      </div>
    </ConfirmDialog>
  );
}
