import { getTranslations } from "next-intl/server";

import { RangeList } from "@/components/admin/range-list";
import { PageHeader } from "@/components/layout/page-header";
import { requireAdminActor } from "@/lib/page-auth";
import { listDoctors } from "@/server/admin/catalog";
import { listTimeOff } from "@/server/admin/schedule";

type TimeOffPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Doctors' time off: current and upcoming, or all with `?past=1`. */
export default async function AdminTimeOffPage({
  searchParams,
}: TimeOffPageProps) {
  const showPast = (await searchParams).past === "1";
  await requireAdminActor("/admin/schedule/time-off");
  const [t, doctors, entries] = await Promise.all([
    getTranslations("admin.timeOff"),
    listDoctors(),
    listTimeOff(showPast ? {} : { from: new Date().toISOString() }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader description={t("intro")} title={t("title")} />
      <RangeList
        entries={entries.map(({ doctorId, ...entry }) => ({
          ...entry,
          resourceId: doctorId,
        }))}
        kind="timeOff"
        pathname="/admin/schedule/time-off"
        resources={doctors.map((d) => ({ id: d.id, name: d.displayName }))}
        showPast={showPast}
      />
    </div>
  );
}
