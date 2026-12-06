import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

export const MAIN_CONTENT_ID = "main-content";

/** Header, one `<main>` landmark and footer for public and client pages. */
export async function SiteShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("common");

  return (
    <div className="flex min-h-screen flex-col">
      <a
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        href={`#${MAIN_CONTENT_ID}`}
      >
        {t("skipToContent")}
      </a>
      <SiteHeader />
      <main className="flex flex-1 flex-col" id={MAIN_CONTENT_ID} tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
