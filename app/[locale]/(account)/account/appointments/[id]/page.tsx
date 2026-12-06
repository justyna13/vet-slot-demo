import { ArrowLeft } from "lucide-react";
import { DateTime } from "luxon";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { AppointmentStatus } from "@/components/account/appointment-status";
import { CancelAppointmentButton } from "@/components/account/cancel-appointment-button";
import { RescheduleDialog } from "@/components/account/reschedule-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireClientActor } from "@/lib/page-auth";
import { priceFormat, visitTypeText } from "@/lib/visit-types";
import { clientAppointmentDetailsSchema } from "@/server/api/schemas";
import { getAppointment } from "@/server/appointments";
import { getPublicBookingRules, listActiveVisitTypes } from "@/server/catalog";
import { ApiError } from "@/server/http/errors";

type AppointmentPageProps = { params: Promise<{ id: string }> };

async function loadAppointment(
  id: string,
  actor: Parameters<typeof getAppointment>[1],
) {
  try {
    // The schema drops staff-only fields (staff note) before rendering.
    return clientAppointmentDetailsSchema.parse(
      await getAppointment(id, actor),
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export default async function AppointmentPage({
  params,
}: AppointmentPageProps) {
  const { id } = await params;
  const { actor } = await requireClientActor(`/account/appointments/${id}`);
  const [appointment, rules, visitTypes, t, tVisitTypes, format] =
    await Promise.all([
      loadAppointment(id, actor),
      getPublicBookingRules(),
      listActiveVisitTypes(),
      getTranslations("appointments"),
      getTranslations("visitTypes"),
      getFormatter(),
    ]);

  const now = DateTime.now().setZone(CLINIC_TIME_ZONE);
  const startsAt = DateTime.fromISO(appointment.startsAt).setZone(
    CLINIC_TIME_ZONE,
  );
  const endsAt = DateTime.fromISO(appointment.endsAt);
  const changeDeadline = startsAt.minus({ hours: rules.cancellationWindowH });
  const isFuture = startsAt > now;
  const isActive = appointment.status === "confirmed" && isFuture;
  // Same rule as the API (plan 7.5); the API checks it again on submit.
  const canChange = isActive && now <= changeDeadline;
  const visitType = visitTypes.find((v) => v.id === appointment.visitTypeId);
  const { name: visitTypeName, description } = visitTypeText(
    tVisitTypes,
    appointment.visitTypeCode,
  );
  const day = format.dateTime(startsAt.toJSDate(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = (value: DateTime) =>
    format.dateTime(value.toJSDate(), { hour: "2-digit", minute: "2-digit" });
  const when = `${day}, ${time(startsAt)}–${time(endsAt)}`;
  const deadline = format.dateTime(changeDeadline.toJSDate(), {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  const today = now.toISODate()!;

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <Link
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2"
          href={
            isActive
              ? "/account/appointments"
              : "/account/appointments?view=history"
          }
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t("backToList")}
        </Link>
        <PageHeader
          actions={
            canChange ? (
              <>
                <RescheduleDialog
                  appointment={appointment}
                  maxDate={now
                    .plus({ days: rules.bookingHorizonDays })
                    .toISODate()!}
                  minDate={today}
                  visitDate={startsAt.toISODate()!}
                />
                <CancelAppointmentButton
                  appointment={appointment}
                  summary={`${visitTypeName} (${appointment.petName}), ${day}, ${time(startsAt)}`}
                />
              </>
            ) : undefined
          }
          description={when}
          title={visitTypeName}
        />
      </div>

      {canChange && (
        <p className="text-muted-foreground">
          {t("changeUntil", { deadline })}
        </p>
      )}
      {isActive && !canChange && (
        <p className="bg-muted rounded-md px-4 py-3" role="note">
          {t("changeClosed", { hours: rules.cancellationWindowH })}
        </p>
      )}

      <section aria-labelledby="details-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="details-title">
          {t("detailsTitle")}
        </h2>
        <dl className="grid gap-x-8 gap-y-3 border-y py-4 sm:grid-cols-[12rem_1fr]">
          <dt className="text-muted-foreground">{t("statusLabel")}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <AppointmentStatus status={appointment.status} />
            {appointment.isUrgent && (
              <span className="text-destructive text-sm font-medium">
                {t("urgent")}
              </span>
            )}
          </dd>
          <dt className="text-muted-foreground">{t("whenLabel")}</dt>
          <dd className="tabular-nums">{when}</dd>
          <dt className="text-muted-foreground">{t("petLabel")}</dt>
          <dd>
            <Link
              className="text-primary font-medium underline-offset-4 hover:underline"
              href={`/account/pets/${appointment.petId}`}
            >
              {appointment.petName}
            </Link>
          </dd>
          <dt className="text-muted-foreground">{t("doctorLabel")}</dt>
          <dd>{appointment.doctorName}</dd>
          <dt className="text-muted-foreground">{t("serviceLabel")}</dt>
          <dd>
            {visitTypeName}
            {visitType && (
              <span className="text-muted-foreground tabular-nums">
                {" "}
                (
                {t("durationAndPrice", {
                  minutes: visitType.durationMin,
                  price: format.number(
                    visitType.priceCents / 100,
                    priceFormat(visitType.priceCents),
                  ),
                })}
                )
              </span>
            )}
            {description && (
              <span className="text-muted-foreground block text-sm">
                {description}
              </span>
            )}
          </dd>
          <dt className="text-muted-foreground">{t("reasonLabel")}</dt>
          <dd className="whitespace-pre-line">{appointment.reason ?? "—"}</dd>
          {appointment.status === "cancelled" && (
            <>
              <dt className="text-muted-foreground">{t("cancelledAtLabel")}</dt>
              <dd>
                {appointment.cancelledAt
                  ? format.dateTime(new Date(appointment.cancelledAt), {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </dd>
              <dt className="text-muted-foreground">
                {t("cancellationReasonLabel")}
              </dt>
              <dd className="whitespace-pre-line">
                {appointment.cancellationReason ?? "—"}
              </dd>
            </>
          )}
        </dl>
      </section>
    </div>
  );
}
