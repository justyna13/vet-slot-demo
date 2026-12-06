"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import { PHONE_PATTERN, updateProfileSchema } from "@/lib/schemas/profile";
import { useZodForm } from "@/lib/use-zod-form";

type ProfileFormProps = {
  profile: {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    marketingConsent: boolean;
  };
};

const FIELDS = ["firstName", "lastName", "phone", "marketingConsent"] as const;

export function ProfileForm({ profile }: ProfileFormProps) {
  const t = useTranslations("account");
  const tValidation = useTranslations("validation");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [formError, setFormError] = useState("");

  const { shape } = updateProfileSchema;
  const schema = z.object({
    firstName: shape.firstName.unwrap(),
    lastName: shape.lastName.unwrap(),
    // Same rule as the API, with a message that shows the expected format.
    phone: z
      .string()
      .trim()
      .regex(PHONE_PATTERN, { message: tValidation("phone") }),
    marketingConsent: z.boolean(),
  });
  const form = useZodForm(schema, {
    defaultValues: {
      firstName: profile.firstName ?? "",
      lastName: profile.lastName ?? "",
      phone: profile.phone ?? "",
      marketingConsent: profile.marketingConsent,
    },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    try {
      await api.patch("/me", { body: values });
      form.reset(values);
      toast.success(t("profileSaved"));
      router.refresh();
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
    }
  });

  return (
    <form className="space-y-4" noValidate onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          error={errors.firstName?.message}
          id="profile-first-name"
          label={t("firstNameLabel")}
        >
          {(control) => (
            <Input
              autoComplete="given-name"
              {...control}
              {...form.register("firstName")}
            />
          )}
        </Field>
        <Field
          error={errors.lastName?.message}
          id="profile-last-name"
          label={t("lastNameLabel")}
        >
          {(control) => (
            <Input
              autoComplete="family-name"
              {...control}
              {...form.register("lastName")}
            />
          )}
        </Field>
      </div>
      <Field
        error={errors.phone?.message}
        hint={t("phoneHint")}
        id="profile-phone"
        label={t("phoneLabel")}
      >
        {(control) => (
          <Input
            autoComplete="tel"
            className="sm:max-w-xs"
            inputMode="tel"
            type="tel"
            {...control}
            {...form.register("phone")}
          />
        )}
      </Field>
      <div className="flex items-start gap-3">
        <Checkbox
          checked={form.watch("marketingConsent")}
          id="profile-marketing"
          onCheckedChange={(checked) =>
            form.setValue("marketingConsent", checked === true, {
              shouldDirty: true,
            })
          }
        />
        <Label className="leading-5 font-normal" htmlFor="profile-marketing">
          {t("marketingConsent")}
        </Label>
      </div>
      {formError && (
        <p className="text-destructive text-sm font-medium" role="alert">
          {formError}
        </p>
      )}
      <Button disabled={isSubmitting || !isDirty} type="submit">
        {isSubmitting ? t("saving") : t("save")}
      </Button>
    </form>
  );
}
