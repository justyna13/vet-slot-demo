import { ArrowLeft } from "lucide-react";
import { DateTime } from "luxon";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { AppointmentStatus } from "@/components/account/appointment-status";
import { PageHeader } from "@/components/layout/page-header";
import { StaffAppointmentActions } from "@/components/staff/appointment-actions";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireStaffActor } from "@/lib/page-auth";
import { visitTypeText } from "@/lib/visit-types";
import { staffAppointmentDetailsSchema } from "@/server/api/schemas";
import { getAppointment } from "@/server/appointments";
import { getPublicBookingRules } from "@/server/catalog";
import { ApiError } from "@/server/http/errors";

type StaffAppointmentPageProps = { params: Promise<{ id: string }> };

async function loadAppointment(
  id: string,
  actor: Parameters<typeof getAppointment>[1],
) {
  try {
    return staffAppointmentDetailsSchema.parse(await getAppointment(id, actor));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

/** One visit for reception: details, status actions, move, cancel, note. */
export default async function StaffAppointmentPage({
  params,
}: StaffAppointmentPageProps) {
  const { id } = await params;
  const { actor } = await requireStaffActor(`/staff/appointments/${id}`);
  const [appointment, rules, t, tVisitTypes, format] = await Promise.all([
    loadAppointment(id, actor),
    getPublicBookingRules(),
    getTranslations("staffCalendar"),
    getTranslations("visitTypes"),
    getFormatter(),
  ]);
  const startsAt = DateTime.fromISO(appointment.startsAt).setZone(
    CLINIC_TIME_ZONE,
  );
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "2-digit", minute: "2-digit" });
  const when = `${format.dateTime(startsAt.toJSDate(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  })}, ${time(appointment.startsAt)}–${time(appointment.endsAt)}`;
  const type = visitTypeText(tVisitTypes, appointment.visitTypeCode).name;

  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-4">
        <Link
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2"
          href={`/staff?date=${startsAt.toISODate()}`}
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t("backToCalendar")}
        </Link>
        <PageHeader
          description={when}
          title={`${appointment.petName} – ${type}`}
        />
      </div>

      <dl className="grid gap-x-8 gap-y-3 border-y py-4 sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted-foreground">{t("status")}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <AppointmentStatus status={appointment.status} />
          {appointment.isUrgent && (
            <span className="text-destructive text-sm font-medium">
              {t("urgent")}
            </span>
          )}
        </dd>
        <dt className="text-muted-foreground">{t("client")}</dt>
        <dd>
          <Link
            className="text-primary focus-visible:ring-ring rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2"
            href={`/staff/clients/${appointment.clientId}`}
          >
            {appointment.clientName}
          </Link>
        </dd>
        <dt className="text-muted-foreground">{t("pet")}</dt>
        <dd>
          <Link
            className="text-primary focus-visible:ring-ring rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2"
            href={`/staff/clients/${appointment.clientId}/pets/${appointment.petId}`}
          >
            {appointment.petName}
          </Link>
        </dd>
        <dt className="text-muted-foreground">{t("doctor")}</dt>
        <dd>{appointment.doctorName}</dd>
        <dt className="text-muted-foreground">{t("room")}</dt>
        <dd>{appointment.roomName}</dd>
        <dt className="text-muted-foreground">{t("reason")}</dt>
        <dd className="whitespace-pre-line">{appointment.reason ?? "—"}</dd>
        {appointment.status === "cancelled" && (
          <>
            <dt className="text-muted-foreground">{t("cancellationReason")}</dt>
            <dd className="whitespace-pre-line">
              {appointment.cancellationReason ?? "—"}
            </dd>
          </>
        )}
      </dl>

      <section aria-labelledby="actions-title" className="space-y-4">
        <h2 className="text-xl font-semibold" id="actions-title">
          {t("actionsTitle")}
        </h2>
        <StaffAppointmentActions
          appointment={appointment}
          bookingHorizonDays={rules.bookingHorizonDays}
        />
      </section>
    </div>
  );
}
