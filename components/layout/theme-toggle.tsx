"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const options = [
  { value: "light", icon: Sun, label: "themeLight" },
  { value: "dark", icon: Moon, label: "themeDark" },
  { value: "system", icon: Monitor, label: "themeSystem" },
] as const;

type ThemeToggleProps = {
  placement?: "header" | "menu";
};

export function ThemeToggle({ placement = "header" }: ThemeToggleProps) {
  const t = useTranslations("common");
  const { theme, setTheme } = useTheme();

  if (placement === "menu") {
    return (
      <fieldset className="space-y-2 border-t px-4 pt-4">
        <legend className="text-sm font-medium">{t("themeToggle")}</legend>
        <div className="space-y-1">
          {options.map(({ value, icon: Icon, label }) => (
            <Button
              aria-pressed={theme === value}
              className="w-full justify-start"
              key={value}
              onClick={() => setTheme(value)}
              type="button"
              variant={theme === value ? "secondary" : "ghost"}
            >
              <Icon aria-hidden className="size-4" />
              {t(label)}
            </Button>
          ))}
        </div>
      </fieldset>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={t("themeToggle")} size="icon" variant="ghost">
          <Sun aria-hidden className="size-5 dark:hidden" />
          <Moon aria-hidden className="hidden size-5 dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup onValueChange={setTheme} value={theme}>
          {options.map(({ value, icon: Icon, label }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon aria-hidden className="size-4" />
              {t(label)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
