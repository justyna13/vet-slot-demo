import type { ReactNode } from "react";

import { AdminNav } from "@/components/layout/admin-nav";
import { SiteShell } from "@/components/layout/site-shell";

/**
 * Admin area frame, as wide as the rest of the site. No auth check here;
 * every page calls `requireAdminActor()`.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
        <AdminNav />
        <div className="min-w-0">{children}</div>
      </div>
    </SiteShell>
  );
}
