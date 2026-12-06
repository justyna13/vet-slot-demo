"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Check } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { PetSummary } from "@/components/account/pet-summary";
import { selectClassName } from "@/components/forms/field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { api, ApiClientError } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import { cn } from "@/lib/utils";
import { priceFormat, visitTypeText } from "@/lib/visit-types";
import {
  clientAppointmentSchema,
  staffAppointmentSchema,
} from "@/server/api/schemas";

import { SlotPicker, type Slot } from "./slot-picker";

type Pet = {
  id: string;
  name: string;
  species: string;
  breed: string | null;
  birthDate: string | null;
};
type VisitType = {
  id: string;
  code: string;
  durationMin: number;
  priceCents: number;
  /** Doctors qualified for this visit type. */
  doctorIds: string[];
};
type Doctor = { id: string; displayName: string };

type BookingWizardProps = {
  pets: Pet[];
  visitTypes: VisitType[];
  doctors: Doctor[];
  /** Bookable clinic-local dates. */
  minDate: string;
  maxDate: string;
  cancellationWindowH: number;
  now: Date;
  initialPetId?: string;
  initialVisitTypeId?: string;
  /**
   * Reception books for a client (`POST /staff/appointments`): slots without
   * the minimum notice, and the confirmation links to staff pages.
   */
  staff?: { clientId: string };
};

const STEPS = ["pet", "service", "time", "summary"] as const;
type Step = 0 | 1 | 2 | 3;

type Booked = { id: string; startsAt: string; doctorName: string };

/** Choice card: a native radio button styled as a selectable row. */
function ChoiceCard({
  name,
  checked,
  onSelect,
  children,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
        "has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-offset-2",
        checked
          ? "border-primary bg-accent"
          : "border-input hover:bg-accent/60",
      )}
    >
      <input
        checked={checked}
        className="accent-primary mt-1 size-4 shrink-0"
        name={name}
        onChange={onSelect}
        type="radio"
      />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

/**
 * Plan FR-C3: pet → service → date and time (optionally a doctor) →
 * summary. The visit is confirmed as soon as the slot is free.
 */
export function BookingWizard({
  pets,
  visitTypes,
  doctors,
  minDate,
  maxDate,
  cancellationWindowH,
  now,
  initialPetId,
  initialVisitTypeId,
  staff,
}: BookingWizardProps) {
  const t = useTranslations("booking");
  const tVisitTypes = useTranslations("visitTypes");
  const format = useFormatter();
  const queryClient = useQueryClient();
  const apiErrorMessage = useApiErrorMessage();
  const doctorSelectId = useId();
  const reasonId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const [step, setStep] = useState<Step>(0);
  const [petId, setPetId] = useState(
    pets.find((p) => p.id === initialPetId)?.id ??
      (pets.length === 1 ? pets[0].id : ""),
  );
  const [visitTypeId, setVisitTypeId] = useState(
    visitTypes.find((v) => v.id === initialVisitTypeId)?.id ?? "",
  );
  /** Empty means any qualified doctor. */
  const [doctorId, setDoctorId] = useState("");
  const [date, setDate] = useState(minDate);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [booked, setBooked] = useState<Booked | null>(null);

  // Moving between steps puts focus on the new step's heading.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step, booked]);

  const pet = pets.find((p) => p.id === petId);
  const visitType = visitTypes.find((v) => v.id === visitTypeId);
  const qualifiedDoctors = doctors.filter((d) =>
    visitType?.doctorIds.includes(d.id),
  );
  // With "any doctor" the first doctor free at that time is booked.
  const slotDoctor = slot
    ? (slot.doctors.find((d) => d.id === doctorId) ?? slot.doctors[0])
    : undefined;
  const canContinue = [!!pet, !!visitType, !!slot && !!slotDoctor, true][step];

  const typeText = (code: string) => visitTypeText(tVisitTypes, code);
  const price = (cents: number) =>
    format.number(cents / 100, priceFormat(cents));
  const when = (startsAt: string) =>
    format.dateTime(new Date(startsAt), {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });

  const goTo = (next: Step) => {
    setError("");
    setStep(next);
  };

  const submit = async () => {
    if (!pet || !visitType || !slot || !slotDoctor || pending) return;
    setPending(true);
    setError("");
    try {
      const body = {
        petId: pet.id,
        visitTypeId: visitType.id,
        doctorId: slotDoctor.id,
        startsAt: slot.startsAt,
        reason: reason.trim() || undefined,
      };
      const appointment = staff
        ? await api.post("/staff/appointments", {
            body,
            schema: staffAppointmentSchema,
          })
        : await api.post("/appointments", {
            body,
            schema: clientAppointmentSchema,
          });
      setBooked({
        id: appointment!.id,
        startsAt: appointment!.startsAt,
        doctorName: slotDoctor.displayName,
      });
      // No router.refresh(): at the visit limit the page would replace this
      // confirmation with the limit message. Account pages load fresh anyway.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["availability"] }),
        queryClient.invalidateQueries({ queryKey: ["staff-calendar"] }),
      ]);
    } catch (caught) {
      setError(apiErrorMessage(caught));
      if (
        caught instanceof ApiClientError &&
        (caught.code === "SLOT_TAKEN" || caught.code === "PET_BUSY")
      ) {
        // Keep pet, service, doctor and day; only the time is chosen again.
        setSlot(null);
        setStep(2);
        await queryClient.invalidateQueries({ queryKey: ["availability"] });
      }
    } finally {
      setPending(false);
    }
  };

  if (booked && pet && visitType) {
    return (
      <section
        aria-labelledby="booked-title"
        className="space-y-6 rounded-xl border p-6 sm:p-8"
      >
        <div className="flex items-start gap-4">
          <span className="bg-primary text-primary-foreground rounded-full p-2.5">
            <CalendarCheck aria-hidden className="size-6" />
          </span>
          <div className="space-y-1">
            <h2
              className="text-2xl font-semibold tracking-tight outline-none"
              id="booked-title"
              ref={headingRef}
              tabIndex={-1}
            >
              {t("bookedTitle")}
            </h2>
            <p className="text-muted-foreground">
              {t(staff ? "bookedTextStaff" : "bookedText")}
            </p>
          </div>
        </div>
        <dl className="grid gap-x-8 gap-y-2 border-y py-4 sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted-foreground">{t("summaryService")}</dt>
          <dd>{typeText(visitType.code).name}</dd>
          <dt className="text-muted-foreground">{t("summaryPet")}</dt>
          <dd>{pet.name}</dd>
          <dt className="text-muted-foreground">{t("summaryTime")}</dt>
          <dd className="tabular-nums">{when(booked.startsAt)}</dd>
          <dt className="text-muted-foreground">{t("summaryDoctor")}</dt>
          <dd>{booked.doctorName}</dd>
        </dl>
        {!staff && (
          <p className="text-muted-foreground text-sm">
            {t("cancelPolicy", { hours: cancellationWindowH })}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Link
            className={buttonVariants()}
            href={
              staff
                ? `/staff/appointments/${booked.id}`
                : `/account/appointments/${booked.id}`
            }
          >
            {t("viewVisit")}
          </Link>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={
              staff
                ? `/staff/clients/${staff.clientId}`
                : "/account/appointments"
            }
          >
            {t(staff ? "backToClient" : "allVisits")}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <nav aria-label={t("stepsLabel")}>
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((key, index) => {
            const done = index < step;
            const current = index === step;
            const content = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums",
                    current &&
                      "bg-primary text-primary-foreground border-primary",
                    done && "border-primary text-primary",
                  )}
                >
                  {done ? <Check className="size-4" /> : index + 1}
                </span>
                <span className="hidden truncate sm:inline">
                  {t(`step.${key}`)}
                </span>
                <span className="sr-only sm:hidden">{t(`step.${key}`)}</span>
              </>
            );
            return (
              <li
                aria-current={current ? "step" : undefined}
                className={cn(
                  "border-t-2 pt-2",
                  current || done ? "border-primary" : "border-border",
                )}
                key={key}
              >
                {done ? (
                  <button
                    className="focus-visible:ring-ring flex w-full items-center gap-2 rounded-sm text-left text-sm font-medium outline-none focus-visible:ring-2"
                    onClick={() => goTo(index as Step)}
                    type="button"
                  >
                    {content}
                  </button>
                ) : (
                  <span
                    className={cn(
                      "flex items-center gap-2 text-sm font-medium",
                      !current && "text-muted-foreground",
                    )}
                  >
                    {content}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="step-title" className="space-y-5">
        <h2
          className="text-xl font-semibold outline-none"
          id="step-title"
          ref={headingRef}
          tabIndex={-1}
        >
          {t(`stepTitle.${STEPS[step]}`)}
        </h2>

        {step === 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {pets.map((option) => (
              <ChoiceCard
                checked={petId === option.id}
                key={option.id}
                name="pet"
                onSelect={() => {
                  setPetId(option.id);
                  setSlot(null);
                }}
              >
                <span className="block font-semibold">{option.name}</span>
                <span className="text-muted-foreground block text-sm">
                  <PetSummary now={now} pet={option} />
                </span>
              </ChoiceCard>
            ))}
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-3">
            {visitTypes.map((option) => {
              const text = typeText(option.code);
              return (
                <ChoiceCard
                  checked={visitTypeId === option.id}
                  key={option.id}
                  name="visit-type"
                  onSelect={() => {
                    setVisitTypeId(option.id);
                    setSlot(null);
                    if (doctorId && !option.doctorIds.includes(doctorId)) {
                      setDoctorId("");
                    }
                  }}
                >
                  <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span className="font-semibold">{text.name}</span>
                    <span className="text-sm tabular-nums">
                      {t("durationAndPrice", {
                        minutes: option.durationMin,
                        price: price(option.priceCents),
                      })}
                    </span>
                  </span>
                  {text.description && (
                    <span className="text-muted-foreground block text-sm">
                      {text.description}
                    </span>
                  )}
                </ChoiceCard>
              );
            })}
          </div>
        )}

        {step === 2 && visitType && pet && (
          <div className="space-y-6">
            <div className="max-w-sm space-y-2">
              <Label htmlFor={doctorSelectId}>{t("doctorLabel")}</Label>
              <select
                className={selectClassName}
                id={doctorSelectId}
                onChange={(event) => {
                  setDoctorId(event.target.value);
                  setSlot(null);
                }}
                value={doctorId}
              >
                <option value="">{t("anyDoctor")}</option>
                {qualifiedDoctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.displayName}
                  </option>
                ))}
              </select>
            </div>
            <SlotPicker
              audience={staff ? "staff" : "client"}
              date={date}
              maxDate={maxDate}
              minDate={minDate}
              onChange={(next) => {
                setSlot(next);
                setError("");
              }}
              onDateChange={(next) => {
                setDate(next);
                setSlot(null);
              }}
              query={{
                visitTypeId: visitType.id,
                petId: pet.id,
                doctorId: doctorId || undefined,
              }}
              value={slot?.startsAt ?? null}
            />
            <p aria-live="polite" className="text-sm">
              {slot && slotDoctor
                ? t("chosenTime", {
                    time: when(slot.startsAt),
                    doctor: slotDoctor.displayName,
                  })
                : ""}
            </p>
          </div>
        )}

        {step === 3 && pet && visitType && slot && slotDoctor && (
          <div className="space-y-5">
            <dl className="divide-y border-y">
              {(
                [
                  ["summaryPet", pet.name, 0],
                  [
                    "summaryService",
                    `${typeText(visitType.code).name} (${t("durationAndPrice", {
                      minutes: visitType.durationMin,
                      price: price(visitType.priceCents),
                    })})`,
                    1,
                  ],
                  ["summaryTime", when(slot.startsAt), 2],
                  ["summaryDoctor", slotDoctor.displayName, 2],
                ] as const
              ).map(([label, value, target]) => (
                <div
                  className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr_auto] sm:items-baseline sm:gap-4"
                  key={label}
                >
                  <dt className="text-muted-foreground">{t(label)}</dt>
                  <dd className="tabular-nums">{value}</dd>
                  <dd>
                    <Button
                      className="h-auto p-0"
                      onClick={() => goTo(target)}
                      type="button"
                      variant="link"
                    >
                      {t("change")}
                      <span className="sr-only">: {t(label)}</span>
                    </Button>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="space-y-2">
              <Label htmlFor={reasonId}>
                {t("reasonLabel")}{" "}
                <span className="text-muted-foreground font-normal">
                  ({t("optional")})
                </span>
              </Label>
              <Textarea
                aria-describedby={`${reasonId}-hint`}
                id={reasonId}
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                value={reason}
              />
              <p
                className="text-muted-foreground text-sm"
                id={`${reasonId}-hint`}
              >
                {t("reasonHint")}
              </p>
            </div>
            {!staff && (
              <p className="text-muted-foreground text-sm">
                {t("cancelPolicy", { hours: cancellationWindowH })}
              </p>
            )}
          </div>
        )}
      </section>

      <div aria-live="assertive">
        {error && (
          <p
            className="border-destructive/40 bg-destructive/5 text-destructive rounded-md border px-4 py-3 text-sm font-medium"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t pt-5">
        {step > 0 ? (
          <Button
            disabled={pending}
            onClick={() => goTo((step - 1) as Step)}
            type="button"
            variant="outline"
          >
            {t("back")}
          </Button>
        ) : (
          <span />
        )}
        {step < 3 ? (
          <Button
            disabled={!canContinue}
            onClick={() => goTo((step + 1) as Step)}
            type="button"
          >
            {t("next")}
          </Button>
        ) : (
          <Button disabled={pending} onClick={submit} type="button">
            {pending ? t("booking") : t("confirm")}
          </Button>
        )}
      </div>
    </div>
  );
}
