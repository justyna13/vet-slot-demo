"use client";

import { Menu } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import { NavLinks, type NavItem } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";

/** The site navigation in a side sheet on small screens. */
export function MobileNav({ items }: { items: readonly NavItem[] }) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);

  return (
    <Sheet onOpenChange={setOpen} open={open}>
      <SheetTrigger asChild>
        <Button
          aria-label={t("openMenu")}
          className="md:hidden"
          size="icon"
          variant="ghost"
        >
          <Menu aria-hidden className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent className="w-72" side="left">
        <SheetHeader>
          <SheetTitle>{t("menu")}</SheetTitle>
        </SheetHeader>
        <nav aria-label={t("menu")} className="px-4">
          <NavLinks
            className="space-y-1"
            items={items}
            onNavigate={() => setOpen(false)}
          />
        </nav>
        <ThemeToggle placement="menu" />
      </SheetContent>
    </Sheet>
  );
}
