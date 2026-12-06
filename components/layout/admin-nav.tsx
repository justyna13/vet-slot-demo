"use client";

import {
  CalendarClock,
  ClipboardList,
  DoorOpen,
  LayoutGrid,
  Settings,
  Stethoscope,
  UserCog,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { NavLinks, type NavItem } from "./nav-links";

export const adminSections = [
  { href: "/admin/doctors", label: "adminDoctors", icon: Stethoscope },
  { href: "/admin/rooms", label: "adminRooms", icon: DoorOpen },
  { href: "/admin/visit-types", label: "adminVisitTypes", icon: ClipboardList },
  { href: "/admin/schedule", label: "adminSchedule", icon: CalendarClock },
  { href: "/admin/users", label: "adminUsers", icon: UserCog },
  { href: "/admin/settings", label: "adminSettings", icon: Settings },
] as const satisfies readonly NavItem[];

const adminNav: readonly NavItem[] = [
  { href: "/admin", label: "adminOverview", icon: LayoutGrid, exact: true },
  ...adminSections,
];

/** Sections of the admin area, as a row above the content. */
export function AdminNav() {
  const t = useTranslations("nav");

  return (
    <nav aria-label={t("adminNav")}>
      <NavLinks
        className="-mx-1 flex gap-1 overflow-x-auto"
        items={adminNav}
        linkClassName="whitespace-nowrap"
      />
    </nav>
  );
}
