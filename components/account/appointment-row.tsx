import { useFormatter, useTranslations } from "next-intl";

import { visitTypeText } from "@/lib/visit-types";

import { AppointmentStatus } from "./appointment-status";

type AppointmentRowProps = {
  appointment: {
    startsAt: string;
    status: "confirmed" | "completed" | "cancelled" | "no_show";
    visitTypeCode: string;
    doctorName: string;
    isUrgent: boolean;
    petName?: string;
  };
};

/** One visit: date and time first, then service, pet, doctor and status. */
export function AppointmentRow({ appointment }: AppointmentRowProps) {
  const t = useTranslations("account");
  const tVisitTypes = useTranslations("visitTypes");
  const format = useFormatter();
  const startsAt = new Date(appointment.startsAt);

  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-6">
      <time
        className="w-52 shrink-0 font-semibold tabular-nums"
        dateTime={appointment.startsAt}
      >
        {format.dateTime(startsAt, {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        })}
        , {format.dateTime(startsAt, { hour: "2-digit", minute: "2-digit" })}
      </time>
      <div className="min-w-0 flex-1">
        <p>
          {visitTypeText(tVisitTypes, appointment.visitTypeCode).name}
          {appointment.petName && (
            <span className="text-muted-foreground">
              {" "}
              ({appointment.petName})
            </span>
          )}
        </p>
        <p className="text-muted-foreground text-sm">
          {appointment.doctorName}
        </p>
      </div>
      <div className="flex gap-2">
        {appointment.isUrgent && (
          <span className="text-destructive text-sm font-medium">
            {t("urgent")}
          </span>
        )}
        <AppointmentStatus status={appointment.status} />
      </div>
    </div>
  );
}
