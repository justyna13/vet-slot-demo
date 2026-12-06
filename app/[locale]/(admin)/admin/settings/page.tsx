import { getTranslations } from "next-intl/server";

import { SettingsForm } from "@/components/admin/settings-form";
import { PageHeader } from "@/components/layout/page-header";
import { requireAdminActor } from "@/lib/page-auth";
import { getSettings } from "@/server/admin/settings";

/** Clinic settings; booking rules apply to the next availability request. */
export default async function AdminSettingsPage() {
  await requireAdminActor("/admin/settings");
  const [t, settings] = await Promise.all([
    getTranslations("admin.settings"),
    getSettings(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader description={t("intro")} title={t("title")} />
      <SettingsForm
        settings={{
          name: settings.name,
          slotStepMin: settings.slotStepMin,
          cancellationWindowH: settings.cancellationWindowH,
          bookingHorizonDays: settings.bookingHorizonDays,
          minNoticeMin: settings.minNoticeMin,
          maxActiveAppointments: settings.maxActiveAppointments,
        }}
      />
    </div>
  );
}
