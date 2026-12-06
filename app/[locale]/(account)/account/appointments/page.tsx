import { CalendarPlus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { AppointmentList } from "@/components/account/appointment-list";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireClientActor } from "@/lib/page-auth";
import { cn } from "@/lib/utils";
import { clientAppointmentDetailsSchema } from "@/server/api/schemas";
import {
  listClientAppointments,
  listMineQuerySchema,
} from "@/server/appointments";

type AppointmentsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const viewSchema = z.object({
  view: z.enum(["upcoming", "history"]).catch("upcoming"),
  page: z.coerce.number().int().min(1).catch(1),
});

const HISTORY_PAGE_SIZE = 20;

export default async function AppointmentsPage({
  searchParams,
}: AppointmentsPageProps) {
  const { view, page } = viewSchema.parse(await searchParams);
  const { actor } = await requireClientActor("/account/appointments");
  const upcoming = view === "upcoming";
  const [t, result] = await Promise.all([
    getTranslations("appointments"),
    listClientAppointments(
      actor,
      listMineQuerySchema.parse(
        // A client has only a few active visits (booking limit); show all.
        upcoming
          ? { scope: "upcoming", pageSize: 100 }
          : { scope: "history", page, pageSize: HISTORY_PAGE_SIZE },
      ),
    ),
  ]);
  const visits = z.array(clientAppointmentDetailsSchema).parse(result.items);
  const pages = Math.max(1, Math.ceil(result.total / HISTORY_PAGE_SIZE));
  const tabs = [
    { view: "upcoming", href: "/account/appointments", label: t("upcoming") },
    {
      view: "history",
      href: "/account/appointments?view=history",
      label: t("history"),
    },
  ] as const;
  const pageHref = (target: number) =>
    `/account/appointments?view=history&page=${target}`;

  return (
    <div className="space-y-8">
      <PageHeader
        actions={
          <Link className={buttonVariants()} href="/book">
            <CalendarPlus aria-hidden className="size-4" />
            {t("bookVisit")}
          </Link>
        }
        description={t("intro")}
        title={t("title")}
      />

      <nav aria-label={t("viewsLabel")} className="flex gap-1 border-b">
        {tabs.map((tab) => (
          <Link
            aria-current={tab.view === view ? "page" : undefined}
            className={cn(
              "focus-visible:ring-ring -mb-px rounded-t-md border-b-2 px-3 py-2 font-medium outline-none focus-visible:ring-2",
              tab.view === view
                ? "border-primary text-foreground"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
            href={tab.href}
            key={tab.view}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {visits.length === 0 ? (
        upcoming ? (
          <EmptyState
            action={
              <Link className={buttonVariants()} href="/book">
                {t("bookVisit")}
              </Link>
            }
            description={t("upcomingEmptyText")}
            title={t("upcomingEmptyTitle")}
          />
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {t("historyEmpty")}
          </p>
        )
      ) : (
        <AppointmentList visits={visits} />
      )}

      {!upcoming && pages > 1 && (
        <nav
          aria-label={t("pagination")}
          className="flex items-center justify-between gap-4"
        >
          {page > 1 ? (
            <Link
              className={buttonVariants({ variant: "outline" })}
              href={pageHref(page - 1)}
            >
              {t("newer")}
            </Link>
          ) : (
            <span />
          )}
          <p className="text-muted-foreground text-sm tabular-nums">
            {t("pageOf", { page, pages })}
          </p>
          {page < pages ? (
            <Link
              className={buttonVariants({ variant: "outline" })}
              href={pageHref(page + 1)}
            >
              {t("older")}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
