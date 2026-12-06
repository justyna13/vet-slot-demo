import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { IntakeForm } from "@/components/staff/intake-form";
import { Link } from "@/i18n/navigation";
import { requireStaffActor } from "@/lib/page-auth";

/** New client account for a visitor without one (plan 7.9). */
export default async function NewClientPage() {
  await requireStaffActor("/staff/clients/new");
  const t = await getTranslations("staffIntake");

  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-4">
        <Link
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2"
          href="/staff/clients"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t("backToClients")}
        </Link>
        <PageHeader description={t("intro")} title={t("title")} />
      </div>
      <IntakeForm />
    </div>
  );
}
