import { CalendarDays } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { adminSections } from "@/components/layout/admin-sections";
import { PageHeader } from "@/components/layout/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireAdminActor } from "@/lib/page-auth";

/** Admin start page: the sections of the panel (no statistics yet). */
export default async function AdminPage() {
  await requireAdminActor("/admin");
  const [t, tNav] = await Promise.all([
    getTranslations("admin"),
    getTranslations("nav"),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Link
            className={buttonVariants({ variant: "outline" })}
            href="/staff"
          >
            <CalendarDays aria-hidden className="size-4" />
            {t("toCalendar")}
          </Link>
        }
        description={t("intro")}
        title={t("title")}
      />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {adminSections.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              className="bg-card hover:bg-accent focus-visible:ring-ring flex h-full flex-col gap-2 rounded-lg border p-4 transition-colors outline-none focus-visible:ring-2 motion-reduce:transition-none"
              href={href}
            >
              <span className="flex items-center gap-2 font-medium">
                <Icon aria-hidden className="text-primary size-5" />
                {tNav(label)}
              </span>
              <span className="text-muted-foreground text-sm">
                {t(`sections.${label}`)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
