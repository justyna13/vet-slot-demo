import { CalendarPlus } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireClientActor } from "@/lib/page-auth";

export default async function AccountPage() {
  const { session } = await requireClientActor("/account");
  const t = await getTranslations("account");

  return (
    <PageHeader
      actions={
        <Link className={buttonVariants()} href="/book">
          <CalendarPlus aria-hidden className="size-4" />
          {t("bookVisit")}
        </Link>
      }
      description={t("dashboardIntro")}
      title={t("greeting", { name: session.user.name })}
    />
  );
}
