"use client";

import { CalendarDays, Users } from "lucide-react";
import { useTranslations } from "next-intl";

import { NavLinks, type NavItem } from "./nav-links";

const staffNav: readonly NavItem[] = [
  { href: "/staff", label: "calendar", icon: CalendarDays, exact: true },
  { href: "/staff/clients", label: "clients", icon: Users },
];

/** Sections of the reception area, as a row above the content. */
export function StaffNav() {
  const t = useTranslations("nav");

  return (
    <nav aria-label={t("staffNav")}>
      <NavLinks
        className="-mx-1 flex gap-1 overflow-x-auto"
        items={staffNav}
        linkClassName="whitespace-nowrap"
      />
    </nav>
  );
}
