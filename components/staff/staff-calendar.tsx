"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { DateTime } from "luxon";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { z } from "zod";

import { AppointmentStatus } from "@/components/account/appointment-status";
import { ErrorState } from "@/components/states/error-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { cn } from "@/lib/utils";
import { visitTypeText } from "@/lib/visit-types";
import { calendarResponseSchema } from "@/server/api/schemas";

import { StaffAppointmentActions } from "./appointment-actions";
import {
  clinicDayRange,
  clinicMinutes,
  hhmmToMinutes,
  placeInLanes,
} from "./calendar-layout";

type Calendar = z.infer<typeof calendarResponseSchema>;
type Visit = Calendar["groups"][number]["appointments"][number];
type GroupBy = Calendar["groupBy"];

type StaffCalendarProps = {
  initialDate: string;
  initialGroupBy: GroupBy;
  openingHours: { weekday: number; opensAt: string; closesAt: string }[];
  bookingHorizonDays: number;
};

/** Height of one minute in the grid. 15 minutes = 24 px, one text line. */
const PX_PER_MINUTE = 1.6;

const statusStyles: Record<Visit["status"], string> = {
  confirmed:
    "bg-primary/12 border-primary/40 text-foreground hover:bg-primary/20",
  completed:
    "bg-secondary border-secondary-foreground/20 text-secondary-foreground hover:bg-secondary/80",
  no_show:
    "bg-destructive/10 border-destructive/40 text-foreground hover:bg-destructive/15",
  cancelled:
    "bg-muted border-dashed border-border text-muted-foreground line-through hover:bg-muted/80",
};

const addDays = (date: string, days: number) =>
  DateTime.fromISO(date).plus({ days }).toISODate()!;
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
const clinicToday = () => DateTime.now().setZone(CLINIC_TIME_ZONE).toISODate()!;

/**
 * Reception day view (plan section 11): one column per doctor or room,
 * visits positioned by clinic time, a "now" line today, time off hatched.
 * Live data: refetched every minute and when the tab gets focus.
 */
export function StaffCalendar({
  initialDate,
  initialGroupBy,
  openingHours,
  bookingHorizonDays,
}: StaffCalendarProps) {
  const t = useTranslations("staffCalendar");
  const tStatus = useTranslations("account");
  const tVisitTypes = useTranslations("visitTypes");
  const format = useFormatter();
  const dateId = useId();
  const cancelledId = useId();
  const [date, setDate] = useState(initialDate);
  const [groupBy, setGroupBy] = useState<GroupBy>(initialGroupBy);
  const [showCancelled, setShowCancelled] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nowMinutes, setNowMinutes] = useState<number | null>(null);
  const [today, setToday] = useState(initialDate);

  // Clock-dependent values are set after mount (no hydration mismatch).
  useEffect(() => {
    const tick = () => {
      setToday(clinicToday());
      setNowMinutes(clinicMinutes(new Date().toISOString()));
    };
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);

  // Keep the URL shareable without a server round trip.
  useEffect(() => {
    const params = new URLSearchParams({ date });
    if (groupBy === "room") params.set("view", "room");
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${params}`,
    );
  }, [date, groupBy]);

  const calendar = useQuery({
    queryKey: ["staff-calendar", { date, groupBy }],
    queryFn: ({ signal }) =>
      api.get("/staff/calendar", {
        query: { ...clinicDayRange(date), groupBy },
        schema: calendarResponseSchema,
        signal,
      }),
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });

  const weekday = DateTime.fromISO(date).weekday;
  const dayHours = openingHours.find((h) => h.weekday === weekday);
  const gridStart = Math.min(
    ...openingHours.map((h) => hhmmToMinutes(h.opensAt)),
    8 * 60,
  );
  const gridEnd = Math.max(
    ...openingHours.map((h) => hhmmToMinutes(h.closesAt)),
    18 * 60,
  );
  const hours = Array.from(
    { length: Math.floor((gridEnd - gridStart) / 60) + 1 },
    (_, index) => Math.ceil(gridStart / 60) + index,
  ).filter((hour) => hour * 60 <= gridEnd);
  const top = (minutes: number) => (minutes - gridStart) * PX_PER_MINUTE;
  const gridHeight = (gridEnd - gridStart) * PX_PER_MINUTE;

  const weekStart = DateTime.fromISO(date).startOf("week").toISODate()!;
  const week = Array.from({ length: 7 }, (_, index) =>
    addDays(weekStart, index),
  );

  const groups = calendar.data?.groups ?? [];
  const selected = groups
    .flatMap((group) => group.appointments)
    .find((visit) => visit.id === selectedId);

  const time = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex items-center gap-1">
          <Button
            aria-label={t("previousWeek")}
            onClick={() => setDate(addDays(date, -7))}
            size="icon"
            variant="ghost"
          >
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          <ul className="flex gap-1">
            {week.map((day) => (
              <li key={day}>
                <button
                  aria-current={day === today ? "date" : undefined}
                  aria-pressed={day === date}
                  className={cn(
                    "focus-visible:ring-ring flex w-12 flex-col items-center rounded-md border py-1 text-center outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
                    day === date
                      ? "bg-primary text-primary-foreground border-primary"
                      : "border-input hover:bg-accent",
                    day === today && day !== date && "border-primary",
                  )}
                  onClick={() => setDate(day)}
                  type="button"
                >
                  <span className="text-xs">
                    {format.dateTime(noon(day), { weekday: "short" })}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {format.dateTime(noon(day), { day: "numeric" })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Button
            aria-label={t("nextWeek")}
            onClick={() => setDate(addDays(date, 7))}
            size="icon"
            variant="ghost"
          >
            <ChevronRight aria-hidden className="size-4" />
          </Button>
          <Button
            className="ml-1"
            disabled={date === today}
            onClick={() => setDate(today)}
            size="sm"
            variant="outline"
          >
            {t("today")}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Label className="sr-only" htmlFor={dateId}>
            {t("dateLabel")}
          </Label>
          <Input
            className="h-9 w-auto"
            id={dateId}
            onChange={(event) =>
              event.target.value && setDate(event.target.value)
            }
            type="date"
            value={date}
          />
        </div>

        <div
          aria-label={t("groupByLabel")}
          className="bg-muted inline-flex rounded-md p-1"
          role="group"
        >
          {(["doctor", "room"] as const).map((option) => (
            <button
              aria-pressed={groupBy === option}
              className={cn(
                "focus-visible:ring-ring rounded px-3 py-1 text-sm font-medium outline-none focus-visible:ring-2",
                groupBy === option
                  ? "bg-background shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              key={option}
              onClick={() => setGroupBy(option)}
              type="button"
            >
              {t(option === "doctor" ? "byDoctor" : "byRoom")}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Checkbox
            checked={showCancelled}
            id={cancelledId}
            onCheckedChange={(checked) => setShowCancelled(checked === true)}
          />
          <Label htmlFor={cancelledId}>{t("showCancelled")}</Label>
        </div>
      </div>

      <h2 className="text-lg font-semibold">
        {format.dateTime(noon(date), {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
        {!dayHours && (
          <span className="text-muted-foreground ml-3 text-base font-normal">
            {t("closed")}
          </span>
        )}
      </h2>

      {calendar.isError && !calendar.data ? (
        <ErrorState onRetry={() => calendar.refetch()} />
      ) : (
        <div
          aria-busy={calendar.isFetching}
          className="overflow-x-auto rounded-lg border"
        >
          <div
            className="grid min-w-max"
            style={{
              gridTemplateColumns: `3.5rem repeat(${Math.max(groups.length, 1)}, minmax(8.5rem, 1fr))`,
            }}
          >
            <div className="bg-muted/50 border-b" />
            {calendar.isPending
              ? Array.from({ length: 4 }, (_, index) => (
                  <div
                    className="bg-muted/50 border-b border-l p-2"
                    key={index}
                  >
                    <Skeleton className="h-5 w-24" />
                  </div>
                ))
              : groups.map((group) => (
                  <div
                    className="bg-muted/50 truncate border-b border-l px-2 py-2 text-sm font-semibold"
                    key={group.id}
                  >
                    {group.name}
                  </div>
                ))}

            <div className="relative" style={{ height: gridHeight }}>
              {hours.map((hour) => (
                <span
                  className="text-muted-foreground absolute right-2 -translate-y-1/2 text-xs tabular-nums"
                  key={hour}
                  style={{ top: top(hour * 60) }}
                >
                  {String(hour).padStart(2, "0")}:00
                </span>
              ))}
            </div>

            {groups.map((group) => {
              const visits = placeInLanes(
                group.appointments
                  .filter((v) => showCancelled || v.status !== "cancelled")
                  .map((visit) => ({
                    ...visit,
                    start: clinicMinutes(visit.startsAt),
                    end: clinicMinutes(visit.endsAt),
                  })),
              );
              return (
                <div
                  className="relative border-l"
                  key={group.id}
                  style={{ height: gridHeight }}
                >
                  {hours.map((hour) => (
                    <div
                      aria-hidden
                      className="border-border/60 absolute inset-x-0 border-t"
                      key={hour}
                      style={{ top: top(hour * 60) }}
                    />
                  ))}
                  {group.unavailable.map((block) => {
                    const start = Math.max(
                      clinicMinutes(block.startsAt),
                      gridStart,
                    );
                    const end = Math.min(
                      block.endsAt >= clinicDayRange(date).to
                        ? gridEnd
                        : clinicMinutes(block.endsAt),
                      gridEnd,
                    );
                    if (end <= start) return null;
                    return (
                      <div
                        className="text-muted-foreground absolute inset-x-0 overflow-hidden bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,var(--color-muted)_6px,var(--color-muted)_12px)] px-2 py-1 text-xs"
                        key={block.startsAt}
                        style={{
                          top: top(start),
                          height: (end - start) * PX_PER_MINUTE,
                        }}
                      >
                        {t("unavailable", { reason: block.reason })}
                      </div>
                    );
                  })}
                  {visits.map((visit) => {
                    const height = Math.max(
                      (visit.end - visit.start) * PX_PER_MINUTE - 2,
                      20,
                    );
                    const type = visitTypeText(
                      tVisitTypes,
                      visit.visitTypeCode,
                    ).name;
                    return (
                      <button
                        className={cn(
                          "focus-visible:ring-ring absolute overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-xs leading-tight outline-none focus-visible:z-10 focus-visible:ring-2",
                          statusStyles[visit.status],
                          visit.isUrgent && "border-l-destructive border-l-4",
                        )}
                        key={visit.id}
                        onClick={() => setSelectedId(visit.id)}
                        style={{
                          top: top(visit.start) + 1,
                          height,
                          left: `calc(${(visit.lane / visit.lanes) * 100}% + 2px)`,
                          width: `calc(${100 / visit.lanes}% - 4px)`,
                        }}
                        type="button"
                      >
                        <span className="font-semibold tabular-nums">
                          {time(visit.startsAt)}
                        </span>{" "}
                        <span className="font-semibold">{visit.petName}</span>
                        <span className="block truncate">{type}</span>
                        {height > 56 && (
                          <span className="block truncate opacity-80">
                            {visit.clientName}
                          </span>
                        )}
                        <span className="sr-only">
                          {`, ${time(visit.startsAt)}–${time(visit.endsAt)}, ${visit.clientName}, ${tStatus(`status.${visit.status}`)}${visit.isUrgent ? `, ${t("urgent")}` : ""}`}
                        </span>
                      </button>
                    );
                  })}
                  {date === today &&
                    nowMinutes !== null &&
                    nowMinutes >= gridStart &&
                    nowMinutes <= gridEnd && (
                      <div
                        aria-hidden
                        className="bg-destructive pointer-events-none absolute inset-x-0 z-10 h-0.5"
                        style={{ top: top(nowMinutes) }}
                      />
                    )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Sheet
        onOpenChange={(open) => !open && setSelectedId(null)}
        open={!!selected}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>
                  {selected.petName} –{" "}
                  {visitTypeText(tVisitTypes, selected.visitTypeCode).name}
                </SheetTitle>
                <SheetDescription>
                  {format.dateTime(new Date(selected.startsAt), {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  })}
                  , {time(selected.startsAt)}–{time(selected.endsAt)}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-6 px-4 pb-6">
                <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">{t("status")}</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <AppointmentStatus status={selected.status} />
                    {selected.isUrgent && (
                      <span className="text-destructive font-medium">
                        {t("urgent")}
                      </span>
                    )}
                  </dd>
                  <dt className="text-muted-foreground">{t("client")}</dt>
                  <dd>{selected.clientName}</dd>
                  <dt className="text-muted-foreground">{t("pet")}</dt>
                  <dd>
                    {selected.petName} (
                    {tStatus(`species.${selected.petSpecies}`)})
                  </dd>
                  <dt className="text-muted-foreground">{t("doctor")}</dt>
                  <dd>{selected.doctorName}</dd>
                  <dt className="text-muted-foreground">{t("room")}</dt>
                  <dd>{selected.roomName}</dd>
                  <dt className="text-muted-foreground">{t("reason")}</dt>
                  <dd className="whitespace-pre-line">
                    {selected.reason ?? "—"}
                  </dd>
                </dl>
                <StaffAppointmentActions
                  appointment={selected}
                  bookingHorizonDays={bookingHorizonDays}
                />
                <Link
                  className={buttonVariants({
                    variant: "link",
                    className: "px-0",
                  })}
                  href={`/staff/appointments/${selected.id}`}
                >
                  <ExternalLink aria-hidden className="size-4" />
                  {t("openVisit")}
                </Link>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
