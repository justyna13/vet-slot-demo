import { ChevronLeft, ChevronRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ComponentProps } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

type Href = ComponentProps<typeof Link>["href"];

/** Previous / next links for a GET-form list; hidden for a single page. */
export async function Pagination({
  page,
  pages,
  hrefFor,
}: {
  page: number;
  pages: number;
  hrefFor: (page: number) => Href;
}) {
  if (pages <= 1) return null;
  const t = await getTranslations("admin.common");
  const link = (disabled: boolean) =>
    cn(
      buttonVariants({ variant: "outline", size: "sm" }),
      disabled && "pointer-events-none opacity-50",
    );

  return (
    <nav
      aria-label={t("pagination")}
      className="flex items-center justify-between gap-4"
    >
      <Link
        aria-disabled={page <= 1}
        className={link(page <= 1)}
        href={hrefFor(page - 1)}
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
        className={link(page >= pages)}
        href={hrefFor(page + 1)}
        tabIndex={page >= pages ? -1 : undefined}
      >
        {t("next")}
        <ChevronRight aria-hidden className="size-4" />
      </Link>
    </nav>
  );
}
