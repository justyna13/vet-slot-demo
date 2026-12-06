"use client";

import {
  CalendarDays,
  LayoutDashboard,
  LogOut,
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
};

export function useSignOut() {
  const router = useRouter();
  const tErrors = useTranslations("errors");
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

  return { signOut, pending };
}

export function UserMenu({ user }: UserMenuProps) {
  const t = useTranslations("nav");
  const { signOut, pending } = useSignOut();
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
