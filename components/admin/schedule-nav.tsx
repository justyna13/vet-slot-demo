"use client";

import { useTranslations } from "next-intl";

import { NavLinks, type NavItem } from "@/components/layout/nav-links";

const scheduleNav: readonly NavItem[] = [
  { href: "/admin/schedule", label: "scheduleHours", exact: true },
  { href: "/admin/schedule/time-off", label: "scheduleTimeOff" },
  { href: "/admin/schedule/room-blocks", label: "scheduleRoomBlocks" },
];

/** Working hours / time off / room blocks, below the admin navigation. */
export function ScheduleNav() {
  const t = useTranslations("nav");
  return (
    <nav aria-label={t("scheduleNav")}>
      <NavLinks
        className="flex gap-1 overflow-x-auto border-b pb-2"
        items={scheduleNav}
        linkClassName="whitespace-nowrap"
      />
    </nav>
  );
}
