"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/forms/field";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { specializationLabel } from "@/lib/catalog-labels";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import {
  doctorFormSchema,
  type AdminDoctor,
  type AdminSpecialization,
} from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";

import { CheckboxField } from "./checkbox-field";
import { EditTrigger } from "./edit-trigger";
import { FormDialog } from "./form-dialog";

const FIELDS = ["displayName", "specializationIds"] as const;

/** Adds a doctor, or edits one when `doctor` is given. */
export function DoctorFormDialog({
  doctor,
  specializations,
}: {
  doctor?: AdminDoctor;
  specializations: AdminSpecialization[];
}) {
  const t = useTranslations("admin.doctors");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const defaults = {
    displayName: doctor?.displayName ?? "",
    active: doctor?.active ?? true,
    specializationIds: doctor?.specializations.map((s) => s.id) ?? [],
  };
  const form = useZodForm(doctorFormSchema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;
  const selected = form.watch("specializationIds");

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    try {
      if (doctor) {
        await api.patch(`/admin/doctors/${doctor.id}`, { body: values });
      } else {
        await api.post("/admin/doctors", { body: values });
      }
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(t("saved", { name: values.displayName }));
    setOpen(false);
    if (!doctor) form.reset(defaults);
    router.refresh();
  });

  return (
    <FormDialog
      formError={formError}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset(defaults);
          setFormError("");
        }
      }}
      onSubmit={submit}
      open={open}
      submitting={isSubmitting}
      title={doctor ? t("editTitle", { name: doctor.displayName }) : t("add")}
      trigger={<EditTrigger addLabel={t("add")} name={doctor?.displayName} />}
    >
      <Field
        error={errors.displayName?.message}
        hint={t("nameHint")}
        id="doctor-name"
        label={t("name")}
      >
        {(control) => (
          <Input
            autoComplete="off"
            {...control}
            {...form.register("displayName")}
          />
        )}
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("specializations")}</legend>
        <p className="text-muted-foreground text-sm">
          {t("specializationsHint")}
        </p>
        <div className="grid gap-2 pt-1 sm:grid-cols-2">
          {specializations.map((specialization) => (
            <CheckboxField
              checked={selected.includes(specialization.id)}
              id={`doctor-specialization-${specialization.id}`}
              key={specialization.id}
              label={specializationLabel(tAdmin, specialization.code)}
              onCheckedChange={(checked) =>
                form.setValue(
                  "specializationIds",
                  checked
                    ? [...selected, specialization.id]
                    : selected.filter((id) => id !== specialization.id),
                  { shouldDirty: true },
                )
              }
            />
          ))}
        </div>
      </fieldset>
      <CheckboxField
        checked={form.watch("active")}
        hint={t("activeHint")}
        id="doctor-active"
        label={tAdmin("common.activeLabel")}
        onCheckedChange={(checked) =>
          form.setValue("active", checked, { shouldDirty: true })
        }
      />
    </FormDialog>
  );
}
