"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Field } from "@/components/forms/field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link, useRouter } from "@/i18n/navigation";
import { api, ApiClientError } from "@/lib/api-client";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import { createClientByStaffSchema } from "@/lib/schemas/client";
import { PHONE_PATTERN } from "@/lib/schemas/profile";
import { useZodForm } from "@/lib/use-zod-form";

const FIELDS = ["firstName", "lastName", "email", "phone"] as const;
const createdSchema = z.object({ id: z.string() });
const existingSchema = z.object({ clientId: z.string() });

/**
 * Intake form (plan 7.9): reception creates a client account for a visitor
 * without one. Two confirmations are required; the read-back one is
 * cleared whenever the e-mail changes. An e-mail that is already
 * registered leads to the existing client instead of a duplicate.
 */
export function IntakeForm() {
  const t = useTranslations("staffIntake");
  const tValidation = useTranslations("validation");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [formError, setFormError] = useState("");
  const [existingId, setExistingId] = useState<string | null>(null);

  const { shape } = createClientByStaffSchema;
  const schema = z.object({
    firstName: shape.firstName,
    lastName: shape.lastName,
    email: shape.email,
    phone: z
      .string()
      .trim()
      .regex(PHONE_PATTERN, { message: tValidation("phone") }),
    privacyConsent: z.boolean().refine(Boolean, t("privacyRequired")),
    emailReadBack: z.boolean().refine(Boolean, t("readBackRequired")),
    marketingConsent: z.boolean(),
  });
  const form = useZodForm(schema, {
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      privacyConsent: false,
      emailReadBack: false,
      marketingConsent: false,
    },
  });
  const { errors, isSubmitting } = form.formState;
  const email = form.watch("email").trim().toLowerCase();
  const emailRegister = form.register("email");

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    setExistingId(null);
    try {
      const created = await api.post("/staff/clients", {
        body: { ...values, privacyConsent: true, emailReadBack: true },
        schema: createdSchema,
      });
      toast.success(
        t("created", { name: `${values.firstName} ${values.lastName}` }),
      );
      router.push(`/staff/clients/${created!.id}?new=1`);
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        error.code === "EMAIL_ALREADY_REGISTERED"
      ) {
        const existing = existingSchema.safeParse(error.details);
        if (existing.success) {
          setExistingId(existing.data.clientId);
          return;
        }
      }
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
    }
  });

  const checkbox = (
    name: "privacyConsent" | "emailReadBack" | "marketingConsent",
    label: string,
  ) => {
    const id = `intake-${name}`;
    const error = errors[name]?.message;
    return (
      <div className="space-y-1">
        <div className="flex items-start gap-3">
          <Checkbox
            aria-describedby={error ? `${id}-error` : undefined}
            aria-invalid={!!error}
            checked={form.watch(name)}
            id={id}
            onCheckedChange={(checked) =>
              form.setValue(name, checked === true, {
                shouldValidate: form.formState.isSubmitted,
              })
            }
          />
          <Label className="leading-5 font-normal" htmlFor={id}>
            {label}
          </Label>
        </div>
        {error && (
          <p
            className="text-destructive pl-7 text-sm font-medium"
            id={`${id}-error`}
          >
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <form className="space-y-6" noValidate onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          error={errors.firstName?.message}
          id="intake-first-name"
          label={t("firstName")}
        >
          {(control) => (
            <Input
              autoComplete="off"
              autoFocus
              {...control}
              {...form.register("firstName")}
            />
          )}
        </Field>
        <Field
          error={errors.lastName?.message}
          id="intake-last-name"
          label={t("lastName")}
        >
          {(control) => (
            <Input
              autoComplete="off"
              {...control}
              {...form.register("lastName")}
            />
          )}
        </Field>
        <Field
          error={errors.email?.message}
          id="intake-email"
          label={t("email")}
        >
          {(control) => (
            <Input
              autoComplete="off"
              inputMode="email"
              spellCheck={false}
              type="email"
              {...control}
              {...emailRegister}
              onChange={(event) => {
                // A changed address has not been read back yet.
                form.setValue("emailReadBack", false);
                setExistingId(null);
                return emailRegister.onChange(event);
              }}
            />
          )}
        </Field>
        <Field
          error={errors.phone?.message}
          hint={t("phoneHint")}
          id="intake-phone"
          label={t("phone")}
        >
          {(control) => (
            <Input
              autoComplete="off"
              inputMode="tel"
              type="tel"
              {...control}
              {...form.register("phone")}
            />
          )}
        </Field>
      </div>

      <fieldset className="space-y-4 rounded-xl border p-4">
        <legend className="px-1 text-sm font-semibold">
          {t("confirmations")}
        </legend>
        <div className="bg-muted/60 rounded-md px-3 py-2">
          <p className="text-muted-foreground text-sm">{t("readBackLead")}</p>
          <p
            aria-live="polite"
            className="text-lg font-semibold break-all tabular-nums"
          >
            {email || t("readBackEmpty")}
          </p>
        </div>
        {checkbox("emailReadBack", t("readBackLabel"))}
        {checkbox("privacyConsent", t("privacyLabel"))}
        {checkbox("marketingConsent", t("marketingLabel"))}
      </fieldset>

      {existingId && (
        <Alert>
          <UserRound aria-hidden className="size-4" />
          <AlertTitle>{t("existingTitle")}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{t("existingText", { email })}</p>
            <Link
              className={buttonVariants({ size: "sm" })}
              href={`/staff/clients/${existingId}`}
            >
              {t("openExisting")}
            </Link>
          </AlertDescription>
        </Alert>
      )}
      {formError && (
        <p className="text-destructive text-sm font-medium" role="alert">
          {formError}
        </p>
      )}

      <div className="flex flex-wrap gap-3 border-t pt-5">
        <Button disabled={isSubmitting} type="submit">
          {isSubmitting ? t("creating") : t("create")}
        </Button>
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/staff/clients"
        >
          {t("cancel")}
        </Link>
      </div>
    </form>
  );
}
