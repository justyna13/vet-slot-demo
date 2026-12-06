"use client";

import { UserCog } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Field, selectClassName } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import {
  USER_ROLES,
  type AdminUser,
  type UserRoleValue,
} from "@/lib/schemas/admin";

import { isReauthError, ReauthError } from "./reauth-error";

/**
 * Changes a user's role (`PATCH /admin/users/:id/role`). The server ends
 * the user's sessions, so a new staff role asks for two-factor at the next
 * sign-in. `disabled` is for the demo admin, whose role changes are refused.
 */
export function UserRoleDialog({
  user,
  disabled,
}: {
  user: AdminUser;
  disabled: boolean;
}) {
  const t = useTranslations("admin.users");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<UserRoleValue>(user.role);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"reauth" | string>("");

  const save = async () => {
    setPending(true);
    setError("");
    try {
      await api.patch(`/admin/users/${user.id}/role`, { body: { role } });
    } catch (caught) {
      setError(isReauthError(caught) ? "reauth" : apiErrorMessage(caught));
      setPending(false);
      return;
    }
    setPending(false);
    setOpen(false);
    toast.success(t("roleSaved", { name: user.name }));
    router.refresh();
  };

  return (
    <Dialog
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        setRole(user.role);
        setError("");
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button
          aria-label={t("changeRoleFor", { name: user.name })}
          disabled={disabled}
          size="icon"
          title={disabled ? t("roleDemoLocked") : t("changeRole")}
          variant="ghost"
        >
          <UserCog aria-hidden className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("roleTitle", { name: user.name })}</DialogTitle>
          <DialogDescription>{t("roleText")}</DialogDescription>
        </DialogHeader>
        <Field id={`role-${user.id}`} label={t("role")}>
          {(control) => (
            <select
              className={selectClassName}
              onChange={(event) => setRole(event.target.value as UserRoleValue)}
              value={role}
              {...control}
            >
              {USER_ROLES.map((value) => (
                <option key={value} value={value}>
                  {t(`roles.${value}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {error === "reauth" ? (
          <ReauthError />
        ) : (
          error && (
            <p className="text-destructive text-sm font-medium" role="alert">
              {error}
            </p>
          )
        )}
        <DialogFooter>
          <Button
            disabled={pending}
            onClick={() => setOpen(false)}
            variant="outline"
          >
            {t("cancel")}
          </Button>
          <Button disabled={pending || role === user.role} onClick={save}>
            {pending ? t("saving") : t("saveRole")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
