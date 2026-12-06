"use client";

import { DateTime } from "luxon";
import { Ban, LockOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/forms/field";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import { banFormSchema, type AdminUser } from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";

import { FormDialog } from "./form-dialog";
import { isReauthError, ReauthError, ReauthMessage } from "./reauth-error";

/**
 * Bans a user (ends their sessions at once and blocks sign-in) with a
 * reason and an optional last day, or lifts the ban.
 */
export function UserBanDialog({ user }: { user: AdminUser }) {
  return user.banned ? <UnbanButton user={user} /> : <BanDialog user={user} />;
}

function BanDialog({ user }: { user: AdminUser }) {
  const t = useTranslations("admin.users");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [reauth, setReauth] = useState(false);
  const today = DateTime.now().setZone(CLINIC_TIME_ZONE).toISODate()!;
  const defaults = { reason: "", until: "" };
  const form = useZodForm(
    banFormSchema.refine((v) => v.until === "" || v.until >= today, {
      path: ["until"],
      message: t("untilPast"),
    }),
    { defaultValues: defaults },
  );
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    setReauth(false);
    // The ban ends at midnight after the chosen day, clinic time.
    const expiresAt = values.until
      ? DateTime.fromISO(values.until, { zone: CLINIC_TIME_ZONE })
          .plus({ days: 1 })
          .toUTC()
          .toISO()!
      : undefined;
    try {
      await api.post(`/admin/users/${user.id}/ban`, {
        body: { reason: values.reason, expiresAt },
      });
    } catch (error) {
      if (isReauthError(error)) setReauth(true);
      else if (
        !applyValidationErrors(error, form.setError, ["reason", "until"])
      ) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(t("banned", { name: user.name }));
    setOpen(false);
    form.reset(defaults);
    router.refresh();
  });

  return (
    <FormDialog
      description={t("banText")}
      formError={formError}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset(defaults);
          setFormError("");
          setReauth(false);
        }
      }}
      onSubmit={submit}
      open={open}
      submitting={isSubmitting}
      title={t("banTitle", { name: user.name })}
      trigger={
        <Button
          aria-label={t("banFor", { name: user.name })}
          size="icon"
          title={t("ban")}
          variant="ghost"
        >
          <Ban aria-hidden className="size-4" />
        </Button>
      }
    >
      <Field
        error={errors.reason?.message}
        hint={t("reasonHint")}
        id={`ban-reason-${user.id}`}
        label={t("reason")}
      >
        {(control) => (
          <Input autoComplete="off" {...control} {...form.register("reason")} />
        )}
      </Field>
      <Field
        error={errors.until?.message}
        hint={t("untilHint")}
        id={`ban-until-${user.id}`}
        label={t("until")}
        optional
      >
        {(control) => (
          <Input
            min={today}
            type="date"
            {...control}
            {...form.register("until")}
          />
        )}
      </Field>
      {reauth && <ReauthError />}
    </FormDialog>
  );
}

function UnbanButton({ user }: { user: AdminUser }) {
  const t = useTranslations("admin.users");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();

  return (
    <ConfirmDialog
      confirmLabel={t("unban")}
      confirmVariant="default"
      description={t("unbanText")}
      onConfirm={async () => {
        try {
          await api.delete(`/admin/users/${user.id}/ban`);
        } catch (error) {
          return isReauthError(error) ? (
            <ReauthMessage />
          ) : (
            apiErrorMessage(error)
          );
        }
        toast.success(t("unbanned", { name: user.name }));
        router.refresh();
      }}
      title={t("unbanTitle", { name: user.name })}
      trigger={
        <Button
          aria-label={t("unbanFor", { name: user.name })}
          size="icon"
          title={t("unban")}
          variant="ghost"
        >
          <LockOpen aria-hidden className="size-4" />
        </Button>
      }
    />
  );
}
