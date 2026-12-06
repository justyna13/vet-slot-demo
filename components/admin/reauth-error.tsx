"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { ApiClientError } from "@/lib/api-client";

export function isReauthError(error: unknown) {
  return (
    error instanceof ApiClientError &&
    error.code === "REAUTHENTICATION_REQUIRED"
  );
}

/**
 * Role changes and bans need a sign-in younger than 15 minutes; this sends
 * the admin to sign in again and back to the user list.
 */
export function ReauthError() {
  return (
    <p className="text-destructive text-sm font-medium" role="alert">
      <ReauthMessage />
    </p>
  );
}

/** The message and link alone, for a container that is already an alert. */
export function ReauthMessage() {
  const t = useTranslations("admin.users");
  return (
    <>
      {t("reauthText")}{" "}
      <Link
        className="underline underline-offset-4"
        href={{ pathname: "/login", query: { next: "/admin/users" } }}
      >
        {t("reauthLink")}
      </Link>
    </>
  );
}
