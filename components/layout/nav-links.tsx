"use client";

import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: string;
  /** Key in the `nav` namespace. */
  label: string;
  icon?: LucideIcon;
  /** Only an exact path match marks the item as current. */
  exact?: boolean;
};

export function isActive(
  pathname: string,
  item: Pick<NavItem, "href" | "exact">,
) {
  return item.exact
    ? pathname === item.href
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

type NavLinksProps = {
  items: readonly NavItem[];
  className?: string;
  linkClassName?: string;
  onNavigate?: () => void;
};

/** Links with `aria-current="page"` on the current section. */
export function NavLinks({
  items,
  className,
  linkClassName,
  onNavigate,
}: NavLinksProps) {
  const t = useTranslations("nav");
  const pathname = usePathname();

  return (
    <ul className={className}>
      {items.map((item) => {
        const active = isActive(pathname, item);
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              aria-current={active ? "page" : undefined}
              className={cn(
                "hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 motion-reduce:transition-none",
                active
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground",
                linkClassName,
              )}
              href={item.href}
              onClick={onNavigate}
            >
              {Icon && <Icon aria-hidden className="size-4" />}
              {t(item.label)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
