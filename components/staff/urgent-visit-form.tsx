"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarCheck, CheckCircle2 } from "lucide-react";
import { DateTime } from "luxon";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { RescheduleDialog } from "@/components/account/reschedule-dialog";
import { selectClassName } from "@/components/forms/field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { ApiClientError } from "@/lib/api-client";
import {
  getStaffCalendar,
  getStaffAvailability,
  createStaffUrgentAppointment,
  patchStaffAppointment,
} from "@/lib/api/client";
import {
  CreateStaffUrgentAppointmentResponse,
  GetStaffAvailabilityResponse,
  GetStaffCalendarResponse,
} from "@/lib/api-zod/schemas";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import { visitTypeText } from "@/lib/visit-types";

import { StaffCancelButton } from "./appointment-actions";
import { clinicDayRange } from "./calendar-layout";

type Pet = { id: string; name: string };
type VisitType = {
  id: string;
  code: string;
  durationMin: number;
  bufferMin: number;
  doctorIds: string[];
};
type Doctor = { id: string; displayName: string };

/** One blocking visit from `409 CONFLICTS_PRESENT` (`details.conflicts`). */
const conflictSchema = z.object({
  id: z.string(),
  kind: z.enum(["doctor", "room"]),
  startsAt: z.string(),
  doctorId: z.string(),
  roomId: z.string(),
});
type Conflict = z.infer<typeof conflictSchema>;
const conflictsDetailsSchema = z.object({ conflicts: z.array(conflictSchema) });

type CalendarVisit = z.infer<
  typeof GetStaffCalendarResponse
>["groups"][number]["appointments"][number];

type UrgentVisitFormProps = {
  clientId: string;
  pets: Pet[];
  visitTypes: VisitType[];
  doctors: Doctor[];
  initialPetId?: string;
  /** Clinic-local `YYYY-MM-DD`: urgent visits start today at the earliest. */
  today: string;
  bookingHorizonDays: number;
};

const calendarKey = (date: string) =>
  ["staff-calendar", { date, groupBy: "doctor" }] as const;

/**
 * Urgent visit (plan 7.6): reception picks the doctor and any time, also
 * outside the slot grid. If visits are in the way, the server answers
 * `409 CONFLICTS_PRESENT`; they are listed here with "move to the next
 * free time", "choose a time" and "cancel". Nothing is moved without a
 * click, and the urgent visit is created only when nothing blocks it.
 */
export function UrgentVisitForm({
  clientId,
  pets,
  visitTypes,
  doctors,
  initialPetId,
  today,
  bookingHorizonDays,
}: UrgentVisitFormProps) {
  const t = useTranslations("staffUrgent");
  const tVisitTypes = useTranslations("visitTypes");
  const format = useFormatter();
  const queryClient = useQueryClient();
  const apiErrorMessage = useApiErrorMessage();
  const ids = {
    pet: useId(),
    type: useId(),
    doctor: useId(),
    date: useId(),
    time: useId(),
    reason: useId(),
  };

  const [petId, setPetId] = useState(
    pets.find((p) => p.id === initialPetId)?.id ??
      (pets.length === 1 ? pets[0].id : ""),
  );
  const [visitTypeId, setVisitTypeId] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [created, setCreated] = useState<{ id: string } | null>(null);

  const visitType = visitTypes.find((v) => v.id === visitTypeId);
  const qualified = doctors.filter((d) => visitType?.doctorIds.includes(d.id));
  const start = time
    ? DateTime.fromISO(`${date}T${time}`, { zone: CLINIC_TIME_ZONE })
    : null;
  const urgentEnd =
    start && visitType
      ? start.plus({ minutes: visitType.durationMin + visitType.bufferMin })
      : null;
  const ready = !!petId && !!visitType && !!doctorId && !!start?.isValid;

  // Any change to the request makes an old conflict list meaningless.
  const change =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setConflicts(null);
      setError("");
    };

  const calendar = useQuery({
    queryKey: calendarKey(date),
    queryFn: async ({ signal }) =>
      GetStaffCalendarResponse.parse(
        await getStaffCalendar(
          { ...clinicDayRange(date), groupBy: "doctor" },
          { signal },
        ),
      ),
    enabled: conflicts !== null,
  });
  const visitsById = new Map(
    (calendar.data?.groups ?? [])
      .flatMap((group) => group.appointments)
      .map((visit) => [visit.id, visit]),
  );
  // A conflict is resolved once its visit was cancelled or changed.
  const isResolved = (conflict: Conflict) => {
    const visit = visitsById.get(conflict.id);
    if (!visit) return calendar.isSuccess;
    return (
      visit.status !== "confirmed" ||
      visit.startsAt !== conflict.startsAt ||
      visit.doctorId !== conflict.doctorId ||
      visit.roomId !== conflict.roomId
    );
  };
  const open = (conflicts ?? []).filter((c) => !isResolved(c));

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["staff-calendar"] }),
      queryClient.invalidateQueries({ queryKey: ["availability"] }),
    ]);

  const submit = async () => {
    if (!ready || !start || pending) return;
    setPending(true);
    setError("");
    try {
      const appointment = CreateStaffUrgentAppointmentResponse.parse(
        await createStaffUrgentAppointment({
          petId,
          visitTypeId,
          doctorId,
          startsAt: start.toUTC().toISO()!,
          reason: reason.trim() || undefined,
        }),
      );
      setConflicts(null);
      setCreated({ id: appointment.id });
      toast.success(t("created"));
      await refresh();
    } catch (caught) {
      const details =
        caught instanceof ApiClientError && caught.code === "CONFLICTS_PRESENT"
          ? conflictsDetailsSchema.safeParse(caught.details)
          : null;
      if (details?.success) {
        setConflicts(details.data.conflicts);
        await refresh();
      } else {
        setError(apiErrorMessage(caught));
      }
    } finally {
      setPending(false);
    }
  };

  const clock = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "2-digit", minute: "2-digit" });

  if (created) {
    return (
      <section
        aria-labelledby="urgent-created"
        className="space-y-5 rounded-xl border p-6"
      >
        <div className="flex items-start gap-4">
          <span className="bg-primary text-primary-foreground rounded-full p-2.5">
            <CalendarCheck aria-hidden className="size-6" />
          </span>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold" id="urgent-created">
              {t("createdTitle")}
            </h2>
            <p className="text-muted-foreground">{t("createdText")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            className={buttonVariants()}
            href={`/staff/appointments/${created.id}`}
          >
            {t("viewVisit")}
          </Link>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/staff?date=${date}`}
          >
            {t("openCalendar")}
          </Link>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/staff/clients/${clientId}`}
          >
            {t("backToClient")}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={ids.pet}>{t("pet")}</Label>
          <select
            className={selectClassName}
            id={ids.pet}
            onChange={(e) => change(setPetId)(e.target.value)}
            value={petId}
          >
            <option disabled value="">
              {t("choose")}
            </option>
            {pets.map((pet) => (
              <option key={pet.id} value={pet.id}>
                {pet.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.type}>{t("visitType")}</Label>
          <select
            className={selectClassName}
            id={ids.type}
            onChange={(e) => {
              const next = visitTypes.find((v) => v.id === e.target.value);
              change(setVisitTypeId)(e.target.value);
              if (next && !next.doctorIds.includes(doctorId)) setDoctorId("");
            }}
            value={visitTypeId}
          >
            <option disabled value="">
              {t("choose")}
            </option>
            {visitTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {visitTypeText(tVisitTypes, type.code).name} (
                {t("minutes", { minutes: type.durationMin })})
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.doctor}>{t("doctor")}</Label>
          <select
            className={selectClassName}
            disabled={!visitType}
            id={ids.doctor}
            onChange={(e) => change(setDoctorId)(e.target.value)}
            value={doctorId}
          >
            <option disabled value="">
              {visitType ? t("choose") : t("chooseTypeFirst")}
            </option>
            {qualified.map((doctor) => (
              <option key={doctor.id} value={doctor.id}>
                {doctor.displayName}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor={ids.date}>{t("date")}</Label>
            <Input
              id={ids.date}
              min={today}
              onChange={(e) =>
                e.target.value && change(setDate)(e.target.value)
              }
              type="date"
              value={date}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.time}>{t("time")}</Label>
            <Input
              id={ids.time}
              onChange={(e) => change(setTime)(e.target.value)}
              step={300}
              type="time"
              value={time}
            />
          </div>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={ids.reason}>
            {t("reason")}{" "}
            <span className="text-muted-foreground font-normal">
              ({t("optional")})
            </span>
          </Label>
          <Textarea
            id={ids.reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            value={reason}
          />
        </div>
      </div>

      {start?.isValid && urgentEnd && (
        <p className="text-sm">
          {t("plannedRange", {
            from: clock(start.toISO()!),
            to: clock(urgentEnd.toISO()!),
          })}
        </p>
      )}

      {conflicts && (
        <section aria-labelledby="conflicts-title" className="space-y-3">
          <h2
            className="flex items-center gap-2 text-lg font-semibold"
            id="conflicts-title"
          >
            <AlertTriangle aria-hidden className="text-destructive size-5" />
            {t("conflictsTitle", { count: conflicts.length })}
          </h2>
          <p className="text-muted-foreground text-sm">{t("conflictsText")}</p>
          <ul className="divide-y rounded-xl border">
            {conflicts.map((conflict) => (
              <ConflictRow
                bookingHorizonDays={bookingHorizonDays}
                conflict={conflict}
                date={date}
                key={conflict.id}
                onChanged={refresh}
                resolved={isResolved(conflict)}
                today={today}
                urgentEnd={urgentEnd?.toUTC().toISO() ?? null}
                visit={visitsById.get(conflict.id)}
              />
            ))}
          </ul>
          <p aria-live="polite" className="text-sm font-medium">
            {open.length === 0 && calendar.isSuccess && (
              <span className="text-primary inline-flex items-center gap-1.5">
                <CheckCircle2 aria-hidden className="size-4" />
                {t("allResolved")}
              </span>
            )}
          </p>
        </section>
      )}

      {error && (
        <p
          className="border-destructive/40 bg-destructive/5 text-destructive rounded-md border px-4 py-3 text-sm font-medium"
          role="alert"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t pt-5">
        <Button
          disabled={
            !ready || pending || (conflicts !== null && open.length > 0)
          }
          onClick={submit}
          type="button"
          variant="destructive"
        >
          <AlertTriangle aria-hidden className="size-4" />
          {pending ? t("creating") : t("create")}
        </Button>
        {conflicts !== null && open.length > 0 && (
          <span className="text-muted-foreground text-sm">
            {t("resolveFirst", { count: open.length })}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * One visit in the way, with the first free time after the urgent visit
 * on the same day (same doctor first, then any doctor) as a one-click move.
 */
function ConflictRow({
  conflict,
  visit,
  resolved,
  date,
  today,
  urgentEnd,
  bookingHorizonDays,
  onChanged,
}: {
  conflict: Conflict;
  visit: CalendarVisit | undefined;
  resolved: boolean;
  date: string;
  today: string;
  urgentEnd: string | null;
  bookingHorizonDays: number;
  onChanged: () => Promise<unknown>;
}) {
  const t = useTranslations("staffUrgent");
  const tVisitTypes = useTranslations("visitTypes");
  const format = useFormatter();
  const apiErrorMessage = useApiErrorMessage();
  const [moving, setMoving] = useState(false);

  const slotsFor = (doctorId?: string) => ({
    queryKey: [
      "availability",
      "staff",
      {
        visitTypeId: visit?.visitTypeId,
        petId: visit?.petId,
        excludeAppointmentId: conflict.id,
        doctorId,
        date,
      },
    ],
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      GetStaffAvailabilityResponse.parse(
        await getStaffAvailability(
          {
            visitTypeId: visit!.visitTypeId,
            petId: visit!.petId,
            excludeAppointmentId: conflict.id,
            doctorId,
            date,
          },
          { signal },
        ),
      ),
    enabled: !!visit && !resolved && !!urgentEnd,
  });
  const sameDoctor = useQuery(slotsFor(visit?.doctorId));
  const anyDoctor = useQuery({
    ...slotsFor(undefined),
    enabled:
      !!visit &&
      !resolved &&
      !!urgentEnd &&
      sameDoctor.isSuccess &&
      !sameDoctor.data.some((slot) => slot.startsAt >= urgentEnd),
  });
  // Times are compared as instants: the server returns UTC ISO strings.
  const after = (
    slots: z.infer<typeof GetStaffAvailabilityResponse> | undefined,
  ) =>
    slots?.find(
      (slot) => urgentEnd && new Date(slot.startsAt) >= new Date(urgentEnd),
    );
  const sameSlot = after(sameDoctor.data);
  const anySlot = sameSlot ? undefined : after(anyDoctor.data);
  const next = sameSlot
    ? {
        startsAt: sameSlot.startsAt,
        doctor: visit!.doctorId,
        name: visit!.doctorName,
      }
    : anySlot
      ? {
          startsAt: anySlot.startsAt,
          doctor: anySlot.doctors[0].id,
          name: anySlot.doctors[0].displayName,
        }
      : null;
  const searching =
    sameDoctor.isLoading ||
    (anyDoctor.isLoading && anyDoctor.fetchStatus !== "idle");

  const clock = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "2-digit", minute: "2-digit" });

  const moveToNext = async () => {
    if (!visit || !next) return;
    setMoving(true);
    try {
      await patchStaffAppointment(visit.id, {
        startsAt: next.startsAt,
        doctorId: next.doctor,
        version: visit.version,
      });
      toast.success(t("movedTo", { time: clock(next.startsAt) }));
    } catch (caught) {
      toast.error(apiErrorMessage(caught));
    } finally {
      setMoving(false);
      await onChanged();
    }
  };

  if (!visit) {
    return (
      <li className="p-4">
        <Skeleton className="h-5 w-2/3" />
      </li>
    );
  }

  const type = visitTypeText(tVisitTypes, visit.visitTypeCode).name;
  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold tabular-nums">
            {clock(visit.startsAt)}–{clock(visit.endsAt)} {visit.petName},{" "}
            {type}
          </p>
          <p className="text-muted-foreground text-sm">
            {visit.clientName}, {visit.doctorName}, {visit.roomName}.{" "}
            {t(conflict.kind === "doctor" ? "kindDoctor" : "kindRoom")}
          </p>
        </div>
        {resolved && (
          <span className="text-primary inline-flex items-center gap-1.5 text-sm font-medium">
            <CheckCircle2 aria-hidden className="size-4" />
            {visit.status === "cancelled" ? t("cancelled") : t("moved")}
          </span>
        )}
      </div>
      {!resolved && (
        <div className="flex flex-wrap items-center gap-2">
          {next ? (
            <Button disabled={moving} onClick={moveToNext} size="sm">
              {t("moveToNext", {
                time: clock(next.startsAt),
                doctor: next.name,
              })}
            </Button>
          ) : (
            <span className="text-muted-foreground text-sm">
              {searching ? t("searching") : t("noFreeTime")}
            </span>
          )}
          <RescheduleDialog
            appointment={visit}
            audience="staff"
            maxDate={DateTime.fromISO(today)
              .plus({ days: bookingHorizonDays })
              .toISODate()!}
            minDate={today}
            visitDate={date}
          />
          <StaffCancelButton
            appointment={visit}
            onDone={async () => {
              await onChanged();
            }}
          />
        </div>
      )}
    </li>
  );
}
