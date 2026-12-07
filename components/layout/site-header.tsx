import { PawPrint } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/page-auth";
import { isDemoMode, isDemoUser } from "@/server/auth/demo";

import { MobileNav } from "./mobile-nav";
import { NavLinks, type NavItem } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

const mainNav: readonly NavItem[] = [
  { href: "/", label: "home", exact: true },
  { href: "/book", label: "book" },
  { href: "/account", label: "account" },
];

/** Staff do not book or have a client account; they get their panel. */
const staffMainNav: readonly NavItem[] = [
  { href: "/", label: "home", exact: true },
  { href: "/staff", label: "staffPanel" },
];

const adminMainNav: readonly NavItem[] = [
  ...staffMainNav,
  { href: "/admin", label: "adminPanel" },
];

/**
 * The navigation depends on the role, so the header waits for the session
 * instead of streaming it in: a placeholder would show the wrong menu for
 * a moment. The session read is cached per request and shared with pages.
 */
async function navItems() {
  const user = await getCurrentUser();
  if (user?.role === "admin") return adminMainNav;
  return user?.role === "reception" ? staffMainNav : mainNav;
}

/** Sign-in links or the user menu; reads the session, so it streams in. */
async function HeaderUser() {
  const [user, t] = await Promise.all([
    getCurrentUser(),
    getTranslations("nav"),
  ]);

  if (user) {
    return (
      <UserMenu
        canSignOutEverywhere={!(isDemoMode() && isDemoUser(user.id))}
        user={user}
      />
    );
  }

  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <Link
        className={buttonVariants({ variant: "ghost", size: "sm" })}
        href="/login"
      >
        {t("signIn")}
      </Link>
      <Link
        className={buttonVariants({
          size: "sm",
          className: "hidden sm:inline-flex",
        })}
        href="/register"
      >
        {t("register")}
      </Link>
    </div>
  );
}

export async function SiteHeader() {
  const [tCommon, tNav, items] = await Promise.all([
    getTranslations("common"),
    getTranslations("nav"),
    navItems(),
  ]);

  return (
    <header className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-40 border-b backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
        <MobileNav items={items} />
        <Link
          className="focus-visible:ring-ring flex items-center gap-2 rounded-md font-semibold outline-none focus-visible:ring-2"
          href="/"
        >
          <PawPrint aria-hidden className="text-primary size-6" />
          <span>{tCommon("appName")}</span>
        </Link>
        <nav aria-label={tNav("mainNav")} className="ml-6 hidden md:block">
          <NavLinks className="flex items-center gap-1" items={items} />
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <div className="hidden md:flex">
            <ThemeToggle />
          </div>
          <Suspense fallback={<Skeleton className="h-9 w-24" />}>
            <HeaderUser />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
