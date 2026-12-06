import { getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export async function SiteFooter({ wide = false }: { wide?: boolean }) {
  const [tCommon, tNav] = await Promise.all([
    getTranslations("common"),
    getTranslations("nav"),
  ]);

  return (
    <footer className="border-t">
      <div
        className={cn(
          "text-muted-foreground mx-auto flex w-full flex-col gap-2 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6",
          wide ? "max-w-[96rem]" : "max-w-6xl",
        )}
      >
        <p>{tCommon("footerNote")}</p>
        <Link
          className="hover:text-foreground focus-visible:ring-ring rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2"
          href="/privacy"
        >
          {tNav("privacy")}
        </Link>
      </div>
    </footer>
  );
}
