"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DateTime } from "luxon";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api-client";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import { cn } from "@/lib/utils";
import { slotSchema } from "@/server/api/schemas";

import { firstFreeDayAfter } from "./first-free-day";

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
  /** Staff see slots without the minimum notice (`/staff/availability`). */
  audience?: Audience;
};

export type Audience = "client" | "staff";

/** Every availability query starts with "availability", so one invalidation refreshes all. */
export const availabilityKey = (
  query: AvailabilityQuery,
  date: string,
  audience: Audience = "client",
) => ["availability", audience, { ...query, date }] as const;

const slotsSchema = z.array(slotSchema);

const fetchSlots =
  (query: AvailabilityQuery, date: string, audience: Audience) =>
  ({ signal }: { signal: AbortSignal }) =>
    api.get(audience === "staff" ? "/staff/availability" : "/availability", {
      query: { ...query, date },
      schema: slotsSchema,
      signal,
    });

const STRIP_DAYS = 7;

/** Calendar dates are formatted as dates, not instants. */
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
const addDays = (date: string, days: number) =>
  DateTime.fromISO(date).plus({ days }).toISODate()!;

const PARTS = ["morning", "afternoon", "evening"] as const;
type Part = (typeof PARTS)[number];

/** Part of day by the clinic's clock, not the browser's. */
function partOfDay(startsAt: string): Part {
  const hour = DateTime.fromISO(startsAt).setZone(CLINIC_TIME_ZONE).hour;
  return hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
}

/**
 * Free slots: a week strip that marks days without free times, a date
 * field to jump further, and the start times of the chosen day as radio
 * buttons grouped by part of day. Slots are live data (TanStack Query).
 */
export function SlotPicker({
  query,
  date,
  onDateChange,
  minDate,
  maxDate,
  value,
  onChange,
  audience = "client",
}: SlotPickerProps) {
  const t = useTranslations("booking");
  const format = useFormatter();
  const apiErrorMessage = useApiErrorMessage();
  const dateId = useId();

  // The strip follows the chosen date when it leaves the visible week.
  const [stripStart, setStripStart] = useState(date);
  if (date < stripStart || date > addDays(stripStart, STRIP_DAYS - 1)) {
    setStripStart(date);
  }
  const days = Array.from({ length: STRIP_DAYS }, (_, index) =>
    addDays(stripStart, index),
  ).filter((day) => day <= maxDate);

  const dayQueries = useQueries({
    queries: days.map((day) => ({
      queryKey: availabilityKey(query, day, audience),
      queryFn: fetchSlots(query, day, audience),
    })),
  });
  const slots = useQuery({
    queryKey: availabilityKey(query, date, audience),
    queryFn: fetchSlots(query, date, audience),
  });

  // Until the user picks a day, a first day without free times moves on to
  // the first day of the strip that has some (e.g. a Sunday start).
  const userPicked = useRef(false);
  const pick = (next: string) => {
    userPicked.current = true;
    onDateChange(next);
  };
  const firstFreeDay = firstFreeDayAfter(
    date,
    days,
    dayQueries.map((dayQuery) => dayQuery.data?.length),
  );
  const selectedEmpty = slots.data?.length === 0;
  useEffect(() => {
    if (!userPicked.current && selectedEmpty && firstFreeDay) {
      userPicked.current = true;
      onDateChange(firstFreeDay);
    }
  }, [selectedEmpty, firstFreeDay, onDateChange]);

  const goToWeek = (start: string) => {
    const clamped = start < minDate ? minDate : start;
    setStripStart(clamped);
    pick(clamped);
  };
  const canGoBack = stripStart > minDate;
  const canGoForward = addDays(stripStart, STRIP_DAYS) <= maxDate;

  const groups = PARTS.map((part) => ({
    part,
    slots: (slots.data ?? []).filter((s) => partOfDay(s.startsAt) === part),
  })).filter((group) => group.slots.length > 0);

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={dateId}>{t("dateLabel")}</Label>
          <Input
            className="h-9 w-auto"
            id={dateId}
            max={maxDate}
            min={minDate}
            onChange={(event) => {
              const next = event.target.value;
              if (next >= minDate && next <= maxDate) pick(next);
            }}
            required
            type="date"
            value={date}
          />
        </div>
        <div className="flex min-w-0 items-stretch gap-1">
          <Button
            aria-label={t("previousWeek")}
            className="h-auto w-8 shrink-0"
            disabled={!canGoBack}
            onClick={() => goToWeek(addDays(stripStart, -STRIP_DAYS))}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          <ul className="grid min-w-0 flex-1 grid-cols-7 gap-1">
            {days.map((day, index) => {
              const dayQuery = dayQueries[index];
              const free = dayQuery.data?.length;
              const unavailable = free === 0;
              const selected = day === date;
              return (
                <li className="min-w-0" key={day}>
                  <button
                    aria-pressed={selected}
                    className={cn(
                      "focus-visible:ring-ring flex h-full w-full min-w-0 flex-col items-center rounded-md border px-0.5 py-1.5 text-center outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
                      selected
                        ? "bg-primary text-primary-foreground border-primary"
                        : unavailable
                          ? "text-muted-foreground border-dashed"
                          : "border-input hover:bg-accent",
                    )}
                    onClick={() => pick(day)}
                    type="button"
                  >
                    <span className="text-xs">
                      {format.dateTime(noon(day), { weekday: "short" })}
                    </span>
                    <span className="text-lg leading-tight font-semibold tabular-nums">
                      {format.dateTime(noon(day), { day: "numeric" })}
                    </span>
                    <span className="text-[0.7rem] leading-tight">
                      {dayQuery.isPending ? (
                        "…"
                      ) : unavailable ? (
                        t("dayFull")
                      ) : dayQuery.isError ? (
                        "?"
                      ) : (
                        <>
                          {/* Phones show only the number; the full label
                              stays for screen readers. */}
                          <span aria-hidden className="sm:hidden">
                            {free}
                          </span>
                          <span className="sr-only sm:not-sr-only">
                            {t("dayFree", { count: free ?? 0 })}
                          </span>
                        </>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <Button
            aria-label={t("nextWeek")}
            className="h-auto w-8 shrink-0"
            disabled={!canGoForward}
            onClick={() => goToWeek(addDays(stripStart, STRIP_DAYS))}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        </div>
      </div>

      <fieldset aria-busy={slots.isPending} className="space-y-3">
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
        ) : groups.length === 0 ? (
          <div className="space-y-2 rounded-md border border-dashed p-4">
            <p className="text-muted-foreground text-sm">{t("noSlots")}</p>
            {date < maxDate && (
              <Button
                onClick={() => pick(addDays(date, 1))}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("tryNextDay")}
              </Button>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <div className="space-y-1.5" key={group.part}>
              <p className="text-muted-foreground text-xs font-medium">
                {t(`partOfDay.${group.part}`)}
              </p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {group.slots.map((slot) => (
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
            </div>
          ))
        )}
      </fieldset>
    </div>
  );
}
