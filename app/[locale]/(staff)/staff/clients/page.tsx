import { ChevronLeft, ChevronRight, Search, UserPlus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { PageHeader } from "@/components/layout/page-header";
import { ClientList } from "@/components/staff/client-list";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { requireStaffActor } from "@/lib/page-auth";
import { cn } from "@/lib/utils";
import { searchClients } from "@/server/clients";

type StaffClientsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const PAGE_SIZE = 20;

const querySchema = z.object({
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).catch(1),
});

/**
 * Client search: a plain GET form, so results are a Server
 * Component read and every search has its own shareable URL.
 */
export default async function StaffClientsPage({
  searchParams,
}: StaffClientsPageProps) {
  const raw = await searchParams;
  const { q, page } = querySchema.parse({
    q: typeof raw.q === "string" ? raw.q : "",
    page: raw.page,
  });
  await requireStaffActor("/staff/clients");
  const [t, result] = await Promise.all([
    getTranslations("staffClients"),
    searchClients({ search: q || undefined, page, pageSize: PAGE_SIZE }),
  ]);
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const pageHref = (target: number) => ({
    pathname: "/staff/clients",
    query: { ...(q ? { q } : {}), ...(target > 1 ? { page: target } : {}) },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Link className={buttonVariants()} href="/staff/clients/new">
            <UserPlus aria-hidden className="size-4" />
            {t("newClient")}
          </Link>
        }
        description={t("intro")}
        title={t("title")}
      />

      <form action="" className="flex max-w-xl gap-2" role="search">
        <Label className="sr-only" htmlFor="client-search">
          {t("searchLabel")}
        </Label>
        <Input
          autoComplete="off"
          defaultValue={q}
          id="client-search"
          name="q"
          placeholder={t("searchPlaceholder")}
          type="search"
        />
        <Button type="submit">
          <Search aria-hidden className="size-4" />
          {t("search")}
        </Button>
      </form>

      <p aria-live="polite" className="text-muted-foreground text-sm">
        {q
          ? t("resultsFor", { count: result.total, query: q })
          : t("allClients", { count: result.total })}
      </p>

      {result.items.length > 0 ? (
        <ClientList clients={result.items} />
      ) : (
        <div className="space-y-1 rounded-xl border border-dashed p-6">
          <p className="font-semibold">{t("emptyTitle")}</p>
          <p className="text-muted-foreground">{t("emptyText")}</p>
          <Link
            className={buttonVariants({
              variant: "link",
              className: "h-auto px-0",
            })}
            href="/staff/clients/new"
          >
            {t("emptyNewClient")}
          </Link>
        </div>
      )}

      {pages > 1 && (
        <nav
          aria-label={t("pagination")}
          className="flex items-center justify-between gap-4"
        >
          <Link
            aria-disabled={page <= 1}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page <= 1 && "pointer-events-none opacity-50",
            )}
            href={pageHref(page - 1)}
            tabIndex={page <= 1 ? -1 : undefined}
          >
            <ChevronLeft aria-hidden className="size-4" />
            {t("previous")}
          </Link>
          <span className="text-muted-foreground text-sm tabular-nums">
            {t("pageOf", { page: Math.min(page, pages), pages })}
          </span>
          <Link
            aria-disabled={page >= pages}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page >= pages && "pointer-events-none opacity-50",
            )}
            href={pageHref(page + 1)}
            tabIndex={page >= pages ? -1 : undefined}
          >
            {t("next")}
            <ChevronRight aria-hidden className="size-4" />
          </Link>
        </nav>
      )}
    </div>
  );
}
