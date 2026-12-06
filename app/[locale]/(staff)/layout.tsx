import type { ReactNode } from "react";

import { SiteShell } from "@/components/layout/site-shell";
import { StaffNav } from "@/components/layout/staff-nav";

/**
 * Reception area frame: wider than the client area (the calendar needs the
 * room). No auth check here; every page calls `requireStaffActor()`.
 */
export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell wide>
      <div className="mx-auto flex w-full max-w-[96rem] flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
        <StaffNav />
        <div className="min-w-0">{children}</div>
      </div>
    </SiteShell>
  );
}
