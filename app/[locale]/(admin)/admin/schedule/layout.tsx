import type { ReactNode } from "react";

import { ScheduleNav } from "@/components/admin/schedule-nav";

/** Schedule sections; every page calls `requireAdminActor()` itself. */
export default function ScheduleLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-6">
      <ScheduleNav />
      {children}
    </div>
  );
}
