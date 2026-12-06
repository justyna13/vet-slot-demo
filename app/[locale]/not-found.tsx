import { SearchX } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { SiteShell } from "@/components/layout/site-shell";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/**
 * Localised 404 inside the site shell. This boundary sits above the route
 * groups, so it renders the shell itself.
 */
export default async function NotFound() {
  const t = await getTranslations("common");

  return (
    <SiteShell>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
        <div className="bg-secondary text-secondary-foreground rounded-full p-3">
          <SearchX aria-hidden className="size-6" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {t("notFoundTitle")}
        </h1>
        <p className="text-muted-foreground">{t("notFoundDescription")}</p>
        <Link className={buttonVariants({ variant: "outline" })} href="/">
          {t("backHome")}
        </Link>
      </div>
    </SiteShell>
  );
}
