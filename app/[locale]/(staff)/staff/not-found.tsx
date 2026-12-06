import { SearchX } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/states/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default async function StaffNotFound() {
  const t = await getTranslations("common");

  return (
    <EmptyState
      action={
        <Link className={buttonVariants({ variant: "outline" })} href="/staff">
          {t("backToStaff")}
        </Link>
      }
      description={t("notFoundDescription")}
      icon={SearchX}
      title={t("notFoundTitle")}
    />
  );
}
