"use client";

import {
  CalendarDays,
  LayoutDashboard,
  LogOut,
  MonitorSmartphone,
  PawPrint,
  User,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import type { CurrentUser } from "@/lib/page-auth";

type UserMenuProps = {
  user: Pick<CurrentUser, "name" | "email" | "role">;
  /** False for the shared demo accounts, whose sessions belong to everyone. */
  canSignOutEverywhere?: boolean;
};

export function useSignOut() {
  const router = useRouter();
  const tErrors = useTranslations("errors");
  const tNav = useTranslations("nav");
  const [pending, setPending] = useState(false);

  const signOut = async () => {
    setPending(true);
    const result = await authClient.signOut();
    setPending(false);

    if (result.error) {
      toast.error(tErrors("UNKNOWN"));
      return;
    }
    router.push("/");
    router.refresh();
  };

  /** FR-A4: ends every session of the account, this one included. */
  const signOutEverywhere = async () => {
    setPending(true);
    const result = await authClient.revokeSessions();
    if (result.error) {
      setPending(false);
      toast.error(tErrors("UNKNOWN"));
      return;
    }
    // The session is already gone; this only clears the cookies.
    await authClient.signOut().catch(() => undefined);
    setPending(false);
    toast.success(tNav("signedOutEverywhere"));
    router.push("/");
    router.refresh();
  };

  return { signOut, signOutEverywhere, pending };
}

export function UserMenu({ user, canSignOutEverywhere = true }: UserMenuProps) {
  const t = useTranslations("nav");
  const { signOut, signOutEverywhere, pending } = useSignOut();
  const isClient = user.role === "client";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Visible name stays part of the accessible name (WCAG 2.5.3). */}
        <Button className="gap-2 px-2 sm:px-3" variant="ghost">
          <User aria-hidden className="size-5" />
          <span className="sr-only">{t("userMenu")}</span>
          <span className="hidden max-w-40 truncate sm:inline">
            {user.name}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="space-y-0.5 font-normal">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="text-muted-foreground truncate text-xs">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isClient ? (
          <>
            <DropdownMenuItem asChild>
              <Link href="/account">
                <LayoutDashboard aria-hidden />
                {t("dashboard")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/account/pets">
                <PawPrint aria-hidden />
                {t("pets")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/account/appointments">
                <CalendarDays aria-hidden />
                {t("appointments")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/account/profile">
                <User aria-hidden />
                {t("profile")}
              </Link>
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem asChild>
            <Link href={user.role === "admin" ? "/admin" : "/staff"}>
              <LayoutDashboard aria-hidden />
              {t(user.role === "admin" ? "adminPanel" : "staffPanel")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={pending} onSelect={signOut}>
          <LogOut aria-hidden />
          {t("signOut")}
        </DropdownMenuItem>
        {canSignOutEverywhere && (
          <DropdownMenuItem disabled={pending} onSelect={signOutEverywhere}>
            <MonitorSmartphone aria-hidden />
            {t("signOutEverywhere")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
