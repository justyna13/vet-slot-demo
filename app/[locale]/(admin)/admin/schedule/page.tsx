import { getFormatter, getTranslations } from "next-intl/server";
import { z } from "zod";

import { DeleteButton } from "@/components/admin/delete-button";
import { WorkingHoursDialog } from "@/components/admin/working-hours-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Link } from "@/i18n/navigation";
import { weekdayDate } from "@/lib/admin-schedule";
import { requireAdminActor } from "@/lib/page-auth";
import { WEEKDAYS } from "@/lib/schemas/admin";
import { cn } from "@/lib/utils";
import { listDoctors } from "@/server/admin/catalog";
import { listWorkingHours } from "@/server/admin/schedule";

type SchedulePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const querySchema = z.object({
  doctor: z.string().max(64).optional().catch(undefined),
});

/**
 * Weekly working hours of one doctor, in clinic time. Several intervals a
 * day make a lunch break; changes apply to availability at once.
 */
export default async function AdminSchedulePage({
  searchParams,
}: SchedulePageProps) {
  const { doctor: doctorParam } = querySchema.parse(await searchParams);
  await requireAdminActor("/admin/schedule");
  const [t, format, doctors] = await Promise.all([
    getTranslations("admin.schedule"),
    getFormatter(),
    listDoctors(),
  ]);
  const doctor =
    doctors.find((d) => d.id === doctorParam) ??
    doctors.find((d) => d.active) ??
    doctors[0];

  if (!doctor) {
    return (
      <>
        <PageHeader title={t("hoursTitle")} />
        <p className="text-muted-foreground">{t("noDoctors")}</p>
      </>
    );
  }

  const hours = await listWorkingHours({ doctorId: doctor.id });

  return (
    <div className="space-y-6">
      <PageHeader description={t("hoursIntro")} title={t("hoursTitle")} />
      <nav aria-label={t("chooseDoctor")}>
        <ul className="flex flex-wrap gap-2">
          {doctors.map((d) => (
            <li key={d.id}>
              <Link
                aria-current={d.id === doctor.id ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring inline-flex items-center rounded-full border px-3 py-1.5 text-sm outline-none focus-visible:ring-2",
                  d.id === doctor.id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "hover:bg-accent",
                  !d.active && "opacity-70",
                )}
                href={{ pathname: "/admin/schedule", query: { doctor: d.id } }}
                scroll={false}
              >
                {d.displayName}
                {!d.active && ` (${t("inactive")})`}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!doctor.active && (
        <Alert>
          <AlertDescription>{t("doctorInactive")}</AlertDescription>
        </Alert>
      )}
      <section aria-labelledby="hours-heading" className="space-y-2">
        <h2 className="text-lg font-semibold" id="hours-heading">
          {doctor.displayName}
        </h2>
        <ul className="divide-y rounded-lg border">
          {WEEKDAYS.map((weekday) => {
            const intervals = hours.filter((h) => h.weekday === weekday);
            const dayName = format.dateTime(weekdayDate(weekday), {
              weekday: "long",
              timeZone: "UTC",
            });
            return (
              <li
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"
                key={weekday}
              >
                <span className="w-32 shrink-0 font-medium capitalize">
                  {dayName}
                </span>
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  {intervals.length === 0 && (
                    <span className="text-muted-foreground text-sm">
                      {t("dayOff")}
                    </span>
                  )}
                  {intervals.map((interval) => (
                    <span
                      className="bg-muted inline-flex items-center rounded-md pl-3 text-sm tabular-nums"
                      key={interval.id}
                    >
                      {interval.startTime}–{interval.endTime}
                      <WorkingHoursDialog
                        doctorId={doctor.id}
                        interval={interval}
                        weekday={weekday}
                      />
                      <DeleteButton
                        description={t("deleteHoursText")}
                        name={`${dayName} ${interval.startTime}–${interval.endTime}`}
                        path={`/admin/working-hours/${interval.id}`}
                      />
                    </span>
                  ))}
                </div>
                <WorkingHoursDialog doctorId={doctor.id} weekday={weekday} />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
