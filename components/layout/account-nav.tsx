"use client";

import { CalendarDays, LayoutDashboard, PawPrint, User } from "lucide-react";
import { useTranslations } from "next-intl";

import { NavLinks, type NavItem } from "./nav-links";

const accountNav: readonly NavItem[] = [
  { href: "/account", label: "dashboard", icon: LayoutDashboard, exact: true },
  { href: "/account/pets", label: "pets", icon: PawPrint },
  { href: "/account/appointments", label: "appointments", icon: CalendarDays },
  { href: "/account/profile", label: "profile", icon: User },
];

/** Sections of the client area: a row on mobile, a sidebar from `md`. */
export function AccountNav() {
  const t = useTranslations("nav");

  return (
    <nav aria-label={t("accountNav")}>
      <NavLinks
        className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:mx-0 md:flex-col md:overflow-visible md:pb-0"
        items={accountNav}
        linkClassName="whitespace-nowrap"
      />
    </nav>
  );
}
