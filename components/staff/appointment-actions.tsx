"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CalendarX, CheckCircle2, UserX } from "lucide-react";
import { DateTime } from "luxon";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { RescheduleDialog } from "@/components/account/reschedule-dialog";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { useApiErrorMessage } from "@/lib/i18n-errors";

export type StaffAppointment = {
  id: string;
  version: number;
  status: "confirmed" | "completed" | "cancelled" | "no_show";
  startsAt: string;
  petId: string;
  visitTypeId: string;
  doctorId: string;
  doctorName: string;
  staffNote: string | null;
};

type Props = {
  appointment: StaffAppointment;
  bookingHorizonDays: number;
};

/** Refreshes every view of visits after a change. */
function useRefreshVisits() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["staff-calendar"] }),
      queryClient.invalidateQueries({ queryKey: ["availability"] }),
    ]);
    router.refresh();
  };
}

/**
 * What reception can do with one visit (plan 7.4-7.5): mark it completed or
 * no-show once it has started, move it, cancel it with a reason, and keep a
 * staff note. Every change sends the visit's `version`.
 */
export function StaffAppointmentActions({
  appointment,
  bookingHorizonDays,
}: Props) {
  const t = useTranslations("staffVisit");
  const apiErrorMessage = useApiErrorMessage();
  const refresh = useRefreshVisits();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const confirmed = appointment.status === "confirmed";
  const started = now >= new Date(appointment.startsAt).getTime();
  const today = DateTime.now().setZone(CLINIC_TIME_ZONE);
  const visitDate = DateTime.fromISO(appointment.startsAt)
    .setZone(CLINIC_TIME_ZONE)
    .toISODate()!;

  const patch = async (
    body: Record<string, unknown>,
    success: string,
  ): Promise<string | void> => {
    setBusy(true);
    try {
      await api.patch(`/staff/appointments/${appointment.id}`, {
        body: { ...body, version: appointment.version },
      });
    } catch (error) {
      await refresh();
      return apiErrorMessage(error);
    } finally {
      setBusy(false);
    }
    toast.success(success);
    await refresh();
  };

  const markCompleted = async () => {
    const error = await patch({ status: "completed" }, t("markedCompleted"));
    if (error) toast.error(error);
  };

  return (
    <div className="space-y-6">
      {confirmed && (
        <div className="flex flex-wrap gap-2">
          {started && (
            <>
              <Button disabled={busy} onClick={markCompleted}>
                <CheckCircle2 aria-hidden className="size-4" />
                {t("markCompleted")}
              </Button>
              <ConfirmDialog
                confirmLabel={t("markNoShow")}
                description={t("noShowText")}
                onConfirm={() =>
                  patch({ status: "no_show" }, t("markedNoShow"))
                }
                title={t("noShowTitle")}
                trigger={
                  <Button disabled={busy} variant="outline">
                    <UserX aria-hidden className="size-4" />
                    {t("markNoShow")}
                  </Button>
                }
              />
            </>
          )}
          <RescheduleDialog
            appointment={appointment}
            audience="staff"
            maxDate={today.plus({ days: bookingHorizonDays }).toISODate()!}
            minDate={today.toISODate()!}
            visitDate={visitDate}
          />
          <StaffCancelButton appointment={appointment} onDone={refresh} />
        </div>
      )}
      <StaffNoteForm
        key={`${appointment.id}-${appointment.version}`}
        onSave={(staffNote) =>
          patch({ staffNote: staffNote || null }, t("noteSaved"))
        }
        staffNote={appointment.staffNote}
      />
    </div>
  );
}

export function StaffCancelButton({
  appointment,
  onDone,
}: {
  appointment: StaffAppointment;
  onDone: () => Promise<void>;
}) {
  const t = useTranslations("staffVisit");
  const apiErrorMessage = useApiErrorMessage();
  const reasonId = useId();
  const [reason, setReason] = useState("");

  const cancel = async () => {
    try {
      await api.post(`/staff/appointments/${appointment.id}/cancel`, {
        body: { reason: reason.trim(), version: appointment.version },
      });
    } catch (error) {
      await onDone();
      return apiErrorMessage(error);
    }
    toast.success(t("cancelled"));
    setReason("");
    await onDone();
  };

  return (
    <ConfirmDialog
      confirmDisabled={reason.trim().length === 0}
      confirmLabel={t("cancelConfirm")}
      description={t("cancelText")}
      dismissLabel={t("keepVisit")}
      onConfirm={cancel}
      title={t("cancelTitle")}
      trigger={
        <Button variant="outline">
          <CalendarX aria-hidden className="size-4" />
          {t("cancel")}
        </Button>
      }
    >
      <div className="space-y-2">
        <Label htmlFor={reasonId}>{t("cancelReasonLabel")}</Label>
        <Textarea
          aria-required
          id={reasonId}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          required
          rows={3}
          value={reason}
        />
      </div>
    </ConfirmDialog>
  );
}

function StaffNoteForm({
  staffNote,
  onSave,
}: {
  staffNote: string | null;
  onSave: (note: string) => Promise<string | void>;
}) {
  const t = useTranslations("staffVisit");
  const noteId = useId();
  const [note, setNote] = useState(staffNote ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = note.trim() !== (staffNote ?? "");

  return (
    <form
      className="space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        setError((await onSave(note.trim())) ?? "");
        setSaving(false);
      }}
    >
      <Label htmlFor={noteId}>{t("noteLabel")}</Label>
      <Textarea
        aria-describedby={`${noteId}-hint`}
        id={noteId}
        maxLength={2000}
        onChange={(event) => setNote(event.target.value)}
        rows={3}
        value={note}
      />
      <p className="text-muted-foreground text-sm" id={`${noteId}-hint`}>
        {t("noteHint")}
      </p>
      {error && (
        <p className="text-destructive text-sm font-medium" role="alert">
          {error}
        </p>
      )}
      <Button
        disabled={!dirty || saving}
        size="sm"
        type="submit"
        variant="outline"
      >
        {saving ? t("saving") : t("saveNote")}
      </Button>
    </form>
  );
}
