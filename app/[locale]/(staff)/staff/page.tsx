import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { requireStaffActor } from "@/lib/page-auth";

/** Reception calendar (Stage 6 step 2 replaces this placeholder). */
export default async function StaffCalendarPage() {
  await requireStaffActor("/staff");
  const t = await getTranslations("staff");

  return (
    <PageHeader description={t("placeholder")} title={t("calendarTitle")} />
  );
}
