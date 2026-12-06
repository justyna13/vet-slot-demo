import { DateTime } from "luxon";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { PageHeader } from "@/components/layout/page-header";
import { StaffCalendar } from "@/components/staff/staff-calendar";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireStaffActor } from "@/lib/page-auth";
import { getClinicInfo, getPublicBookingRules } from "@/server/catalog";

type StaffCalendarPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const viewSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  view: z.enum(["doctor", "room"]).catch("doctor"),
});

/** Reception calendar; the visits themselves are live data (ADR-018). */
export default async function StaffCalendarPage({
  searchParams,
}: StaffCalendarPageProps) {
  const { date, view } = viewSchema.parse(await searchParams);
  await requireStaffActor("/staff");
  const [t, clinic, rules] = await Promise.all([
    getTranslations("staffCalendar"),
    getClinicInfo(),
    getPublicBookingRules(),
  ]);
  const initialDate =
    date && DateTime.fromISO(date).isValid
      ? date
      : DateTime.now().setZone(CLINIC_TIME_ZONE).toISODate()!;

  return (
    <div className="space-y-6">
      <PageHeader description={t("intro")} title={t("title")} />
      <StaffCalendar
        bookingHorizonDays={rules.bookingHorizonDays}
        initialDate={initialDate}
        initialGroupBy={view}
        slotStepMin={rules.slotStepMin}
        openingHours={clinic.openingHours}
      />
    </div>
  );
}
