import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/layout/page-header";
import { requireStaffActor } from "@/lib/page-auth";

/** Client search (Stage 6 step 4 replaces this placeholder). */
export default async function StaffClientsPage() {
  await requireStaffActor("/staff/clients");
  const t = await getTranslations("staff");

  return (
    <PageHeader description={t("placeholder")} title={t("clientsTitle")} />
  );
}
