"use client";

import { LayoutGrid } from "lucide-react";
import { useTranslations } from "next-intl";

import { adminSections } from "./admin-sections";
import { NavLinks, type NavItem } from "./nav-links";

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
