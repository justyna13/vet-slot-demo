import type { ReactNode } from "react";

import { AccountNav } from "@/components/layout/account-nav";
import { SiteShell } from "@/components/layout/site-shell";

/**
 * Client area frame. No auth check here: layouts do not re-render on client
 * navigation, so every page calls `requireClientActor()` (ADR-018).
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell>
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 py-6 sm:px-6 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10 md:py-10">
        <aside className="min-w-0 md:pt-1">
          <AccountNav />
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </SiteShell>
  );
}
