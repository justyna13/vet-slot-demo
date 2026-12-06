"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";

type DemoRole = "client" | "reception" | "admin";

type DemoSignInProps = {
  signIn: (role: DemoRole) => Promise<{ destination: string }>;
  /** Where a client goes afterwards, if the login page got `?next=`. */
  next?: string;
};

const roles = [
  { role: "client", label: "demoClient" },
  { role: "reception", label: "demoReception" },
  { role: "admin", label: "demoAdmin" },
] as const;

/** "Enter as …" buttons for the demo (plan 9.5). */
export function DemoSignIn({ signIn, next }: DemoSignInProps) {
  const t = useTranslations("auth");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  const enter = (role: DemoRole) =>
    startTransition(async () => {
      setFailed(false);
      try {
        const { destination } = await signIn(role);
        router.replace(role === "client" && next ? next : destination);
        router.refresh();
      } catch {
        setFailed(true);
      }
    });

  return (
    <section aria-labelledby="demo-title" className="space-y-3 border-t pt-4">
      <h2 className="text-sm font-semibold" id="demo-title">
        {t("demoTitle")}
      </h2>
      <div className="grid gap-2 sm:grid-cols-3">
        {roles.map(({ role, label }) => (
          <Button
            disabled={pending}
            key={role}
            onClick={() => enter(role)}
            type="button"
            variant="outline"
          >
            {t(label)}
          </Button>
        ))}
      </div>
      {failed && (
        <p className="text-destructive text-sm" role="alert">
          {t("errorGeneric")}
        </p>
      )}
    </section>
  );
}
