import { ChevronRight } from "lucide-react";
import type { ComponentProps } from "react";

import { Link } from "@/i18n/navigation";

import { AppointmentRow } from "./appointment-row";

type Visit = ComponentProps<typeof AppointmentRow>["appointment"] & {
  id: string;
};

/** Visits as one list of links; the whole row opens the visit. */
export function AppointmentList({
  visits,
  basePath = "/account/appointments",
}: {
  visits: Visit[];
  /** Where a row links to: the client's or the staff visit page. */
  basePath?: string;
}) {
  return (
    <ul className="divide-y border-y">
      {visits.map((visit) => (
        <li key={visit.id}>
          <Link
            className="hover:bg-accent/60 focus-visible:ring-ring -mx-2 flex items-center gap-2 rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-inset"
            href={`${basePath}/${visit.id}`}
          >
            <div className="min-w-0 flex-1">
              <AppointmentRow appointment={visit} />
            </div>
            <ChevronRight
              aria-hidden
              className="text-muted-foreground size-5 shrink-0"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
