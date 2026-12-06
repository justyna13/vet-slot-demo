"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateTime } from "luxon";
import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import { cn } from "@/lib/utils";
import { slotSchema } from "@/server/api/schemas";

export type Slot = z.infer<typeof slotSchema>;

export type AvailabilityQuery = {
  visitTypeId: string;
  petId?: string;
  doctorId?: string;
  /** When rescheduling: the visit's own time counts as free. */
  excludeAppointmentId?: string;
};

type SlotPickerProps = {
  query: AvailabilityQuery;
  /** Clinic-local `YYYY-MM-DD`. */
  date: string;
  onDateChange: (date: string) => void;
  /** First and last bookable clinic-local dates. */
  minDate: string;
  maxDate: string;
  /** `startsAt` of the chosen slot. */
  value: string | null;
  onChange: (slot: Slot) => void;
};

export const availabilityKey = (query: AvailabilityQuery, date: string) =>
  ["availability", { ...query, date }] as const;

const slotsSchema = z.array(slotSchema);

/** Calendar dates are formatted as dates, not instants. */
const noon = (date: string) => new Date(`${date}T12:00:00Z`);

/**
 * One day of free slots: a date field with previous/next day buttons and
 * the start times as radio buttons. Slots are live data (TanStack Query).
 */
export function SlotPicker({
  query,
  date,
  onDateChange,
  minDate,
  maxDate,
  value,
  onChange,
}: SlotPickerProps) {
  const t = useTranslations("booking");
  const format = useFormatter();
  const apiErrorMessage = useApiErrorMessage();
  const dateId = useId();
  const slots = useQuery({
    queryKey: availabilityKey(query, date),
    queryFn: ({ signal }) =>
      api.get("/availability", {
        query: { ...query, date },
        schema: slotsSchema,
        signal,
      }),
  });

  const shift = (days: number) =>
    DateTime.fromISO(date).plus({ days }).toISODate()!;
  const canGoBack = date > minDate;
  const canGoForward = date < maxDate;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={dateId}>{t("dateLabel")}</Label>
        <div className="flex items-center gap-2">
          <Button
            aria-label={t("previousDay")}
            disabled={!canGoBack}
            onClick={() => onDateChange(shift(-1))}
            size="icon"
            type="button"
            variant="outline"
          >
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          <Input
            className="w-auto"
            id={dateId}
            max={maxDate}
            min={minDate}
            onChange={(event) => {
              const next = event.target.value;
              if (next >= minDate && next <= maxDate) onDateChange(next);
            }}
            required
            type="date"
            value={date}
          />
          <Button
            aria-label={t("nextDay")}
            disabled={!canGoForward}
            onClick={() => onDateChange(shift(1))}
            size="icon"
            type="button"
            variant="outline"
          >
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        </div>
      </div>

      <fieldset aria-busy={slots.isPending} className="space-y-2">
        <legend className="text-sm font-medium">
          {t("slotsLegend", {
            date: format.dateTime(noon(date), {
              weekday: "long",
              day: "numeric",
              month: "long",
            }),
          })}
        </legend>
        {slots.isPending ? (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton className="h-10" key={index} />
            ))}
          </div>
        ) : slots.isError ? (
          <div className="space-y-2" role="alert">
            <p className="text-destructive text-sm">
              {apiErrorMessage(slots.error)}
            </p>
            <Button
              onClick={() => slots.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("retry")}
            </Button>
          </div>
        ) : slots.data.length === 0 ? (
          <div className="space-y-2 rounded-md border border-dashed p-4">
            <p className="text-muted-foreground text-sm">{t("noSlots")}</p>
            {canGoForward && (
              <Button
                onClick={() => onDateChange(shift(1))}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("tryNextDay")}
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {slots.data.map((slot) => (
              <label
                className={cn(
                  "flex h-10 cursor-pointer items-center justify-center rounded-md border text-sm font-medium tabular-nums transition-colors",
                  "has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-offset-2",
                  value === slot.startsAt
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-input hover:bg-accent",
                )}
                key={slot.startsAt}
              >
                <input
                  checked={value === slot.startsAt}
                  className="sr-only"
                  name="slot"
                  onChange={() => onChange(slot)}
                  type="radio"
                  value={slot.startsAt}
                />
                {format.dateTime(new Date(slot.startsAt), {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </label>
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
}
