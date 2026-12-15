"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { SlotPicker, type Slot } from "@/components/booking/slot-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import { ApiClientError } from "@/lib/api-client";
import {
  patchStaffAppointment,
  rescheduleOwnAppointment,
} from "@/lib/api/client";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import { cn } from "@/lib/utils";

type RescheduleDialogProps = {
  appointment: {
    id: string;
    petId: string;
    visitTypeId: string;
    doctorId: string;
    doctorName: string;
    startsAt: string;
    version: number;
  };
  /** Clinic-local `YYYY-MM-DD` of the visit, and the bookable range. */
  visitDate: string;
  minDate: string;
  maxDate: string;
  /** Staff move through `PATCH /staff/appointments/{id}`, without the client window. */
  audience?: "client" | "staff";
};

type DoctorChoice = "same" | "any";

/**
 * Moves a visit to another free slot in one request. By default only the
 * current doctor's slots are shown; "any doctor" widens the search.
 */
export function RescheduleDialog({
  appointment,
  visitDate,
  minDate,
  maxDate,
  audience = "client",
}: RescheduleDialogProps) {
  const t = useTranslations("appointments");
  const format = useFormatter();
  const router = useRouter();
  const queryClient = useQueryClient();
  const apiErrorMessage = useApiErrorMessage();
  const initialDate =
    visitDate < minDate ? minDate : visitDate > maxDate ? maxDate : visitDate;
  const [open, setOpen] = useState(false);
  const [doctorChoice, setDoctorChoice] = useState<DoctorChoice>("same");
  const [date, setDate] = useState(initialDate);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const reset = () => {
    setDoctorChoice("same");
    setDate(initialDate);
    setSlot(null);
    setError("");
  };

  // With "any doctor" the current doctor is kept when free at that time.
  const doctor = slot
    ? (slot.doctors.find((d) => d.id === appointment.doctorId) ??
      slot.doctors[0])
    : undefined;
  const unchanged =
    slot?.startsAt === appointment.startsAt &&
    doctor?.id === appointment.doctorId;

  const submit = async () => {
    if (!slot || !doctor) return;
    setPending(true);
    setError("");
    try {
      const body = {
        startsAt: slot.startsAt,
        doctorId: doctor.id,
        version: appointment.version,
      };
      if (audience === "staff") {
        await patchStaffAppointment(appointment.id, body);
      } else {
        await rescheduleOwnAppointment(appointment.id, body);
      }
    } catch (caught) {
      setPending(false);
      setError(apiErrorMessage(caught));
      if (
        caught instanceof ApiClientError &&
        (caught.code === "SLOT_TAKEN" || caught.code === "PET_BUSY")
      ) {
        setSlot(null);
        await queryClient.invalidateQueries({ queryKey: ["availability"] });
      } else {
        // Window passed or someone else changed the visit: show fresh data.
        await queryClient.invalidateQueries({ queryKey: ["staff-calendar"] });
        router.refresh();
      }
      return;
    }
    setPending(false);
    setOpen(false);
    reset();
    toast.success(t("rescheduled"));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["availability"] }),
      queryClient.invalidateQueries({ queryKey: ["staff-calendar"] }),
    ]);
    router.refresh();
  };

  const startsAt = (value: string) =>
    format.dateTime(new Date(value), {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <Dialog
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) reset();
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <CalendarClock aria-hidden className="size-4" />
          {t("reschedule")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("rescheduleTitle")}</DialogTitle>
          <DialogDescription>
            {t("rescheduleCurrent", { time: startsAt(appointment.startsAt) })}
          </DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("doctorLegend")}</legend>
          <div className="flex flex-wrap gap-2">
            {(["same", "any"] as const).map((choice) => (
              <label
                className={cn(
                  "border-input hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                  "has-[:focus-visible]:ring-ring has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-2",
                )}
                key={choice}
              >
                <input
                  checked={doctorChoice === choice}
                  className="accent-primary"
                  name="doctor-choice"
                  onChange={() => {
                    setDoctorChoice(choice);
                    setSlot(null);
                  }}
                  type="radio"
                />
                {choice === "same"
                  ? t("sameDoctor", { name: appointment.doctorName })
                  : t("anyDoctor")}
              </label>
            ))}
          </div>
        </fieldset>

        <SlotPicker
          date={date}
          maxDate={maxDate}
          minDate={minDate}
          audience={audience}
          onChange={(next) => {
            setSlot(next);
            setError("");
          }}
          onDateChange={(next) => {
            setDate(next);
            setSlot(null);
          }}
          query={{
            visitTypeId: appointment.visitTypeId,
            petId: appointment.petId,
            excludeAppointmentId: appointment.id,
            doctorId:
              doctorChoice === "same" ? appointment.doctorId : undefined,
          }}
          value={slot?.startsAt ?? null}
        />

        <p aria-live="polite" className="text-sm">
          {slot && doctor
            ? unchanged
              ? t("sameAsBefore")
              : t("newTime", {
                  time: startsAt(slot.startsAt),
                  doctor: doctor.displayName,
                })
            : ""}
        </p>
        {error && (
          <p className="text-destructive text-sm font-medium" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button
            disabled={pending}
            onClick={() => setOpen(false)}
            type="button"
            variant="outline"
          >
            {t("close")}
          </Button>
          <Button
            disabled={!slot || unchanged || pending}
            onClick={submit}
            type="button"
          >
            {pending ? t("saving") : t("rescheduleConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
