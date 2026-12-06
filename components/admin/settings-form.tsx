"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Field, selectClassName } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import {
  SLOT_STEPS,
  settingsFormSchema,
  type AdminSettings,
} from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";

const FIELDS = [
  "name",
  "slotStepMin",
  "cancellationWindowH",
  "bookingHorizonDays",
  "minNoticeMin",
  "maxActiveAppointments",
] as const;

const NUMBER_FIELDS = [
  { name: "cancellationWindowH", min: 0, max: 168 },
  { name: "bookingHorizonDays", min: 1, max: 365 },
  { name: "minNoticeMin", min: 0, max: 10_080 },
  { name: "maxActiveAppointments", min: 1, max: 50 },
] as const;

/** Clinic name and online booking rules (`PATCH /admin/settings`). */
export function SettingsForm({ settings }: { settings: AdminSettings }) {
  const t = useTranslations("admin.settings");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [formError, setFormError] = useState("");
  const defaults = {
    name: settings.name,
    slotStepMin: settings.slotStepMin,
    cancellationWindowH: settings.cancellationWindowH,
    bookingHorizonDays: settings.bookingHorizonDays,
    minNoticeMin: settings.minNoticeMin,
    maxActiveAppointments: settings.maxActiveAppointments,
  };
  const form = useZodForm(settingsFormSchema, { defaultValues: defaults });
  const { errors, isSubmitting, isDirty } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    try {
      await api.patch("/admin/settings", { body: values });
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    form.reset(values);
    toast.success(t("saved"));
    router.refresh();
  });

  return (
    <form className="max-w-2xl space-y-6" noValidate onSubmit={submit}>
      <Field
        error={errors.name?.message}
        hint={t("nameHint")}
        id="settings-name"
        label={t("name")}
      >
        {(control) => (
          <Input autoComplete="off" {...control} {...form.register("name")} />
        )}
      </Field>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold">{t("bookingRules")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            error={errors.slotStepMin?.message}
            hint={t("slotStepHint")}
            id="settings-slot-step"
            label={t("slotStepMin")}
          >
            {(control) => (
              <select
                className={selectClassName}
                {...control}
                {...form.register("slotStepMin", { valueAsNumber: true })}
              >
                {SLOT_STEPS.map((step) => (
                  <option key={step} value={step}>
                    {t("minutes", { count: step })}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {NUMBER_FIELDS.map(({ name, min, max }) => (
            <Field
              error={errors[name]?.message}
              hint={t(`${name}Hint`)}
              id={`settings-${name}`}
              key={name}
              label={t(name)}
            >
              {(control) => (
                <Input
                  inputMode="numeric"
                  max={max}
                  min={min}
                  type="number"
                  {...control}
                  {...form.register(name, { valueAsNumber: true })}
                />
              )}
            </Field>
          ))}
        </div>
      </fieldset>
      {formError && (
        <p className="text-destructive text-sm font-medium" role="alert">
          {formError}
        </p>
      )}
      <div className="flex gap-2">
        <Button disabled={isSubmitting || !isDirty} type="submit">
          {isSubmitting ? t("saving") : t("save")}
        </Button>
        <Button
          disabled={isSubmitting || !isDirty}
          onClick={() => form.reset(defaults)}
          type="button"
          variant="outline"
        >
          {t("reset")}
        </Button>
      </div>
    </form>
  );
}
