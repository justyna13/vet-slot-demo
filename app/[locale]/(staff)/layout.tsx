import type { ReactNode } from "react";

import { SiteShell } from "@/components/layout/site-shell";
import { StaffNav } from "@/components/layout/staff-nav";

/**
 * Reception area frame, as wide as the rest of the site. No auth check
 * here; every page calls `requireStaffActor()`.
 */
export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
        <StaffNav />
        <div className="min-w-0">{children}</div>
      </div>
    </SiteShell>
  );
}
