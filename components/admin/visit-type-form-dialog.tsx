"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Field, selectClassName } from "@/components/forms/field";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { specializationLabel } from "@/lib/catalog-labels";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import {
  centsToZloty,
  ROOM_TYPES,
  visitTypeFormSchema,
  zlotyToCents,
  type AdminSpecialization,
  type AdminVisitType,
} from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";
import { visitTypeText } from "@/lib/visit-types";

import { CheckboxField } from "./checkbox-field";
import { EditTrigger } from "./edit-trigger";
import { FormDialog } from "./form-dialog";

const FIELDS = [
  "code",
  "durationMin",
  "bufferMin",
  "roomType",
  "requiredSpecializationId",
] as const;

/**
 * Adds a visit type, or edits one when `visitType` is given. The code is
 * the key of the type's translated name, so it is fixed after creation.
 */
export function VisitTypeFormDialog({
  visitType,
  specializations,
}: {
  visitType?: AdminVisitType;
  specializations: AdminSpecialization[];
}) {
  const t = useTranslations("admin.visitTypes");
  const tAdmin = useTranslations("admin");
  const tVisitTypes = useTranslations("visitTypes");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const name = visitType
    ? visitTypeText(tVisitTypes, visitType.code).name
    : undefined;
  const defaults = {
    code: visitType?.code ?? "",
    durationMin: visitType?.durationMin ?? 30,
    bufferMin: visitType?.bufferMin ?? 0,
    roomType: visitType?.roomType ?? "consultation",
    requiredSpecializationId: visitType?.requiredSpecializationId ?? "",
    price: visitType ? centsToZloty(visitType.priceCents) : "",
    active: visitType?.active ?? true,
  };
  const form = useZodForm(visitTypeFormSchema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    const body = {
      durationMin: values.durationMin,
      bufferMin: values.bufferMin,
      roomType: values.roomType,
      requiredSpecializationId: values.requiredSpecializationId || null,
      priceCents: zlotyToCents(values.price),
      active: values.active,
    };
    try {
      if (visitType) {
        await api.patch(`/admin/visit-types/${visitType.id}`, { body });
      } else {
        await api.post("/admin/visit-types", {
          body: { ...body, code: values.code },
        });
      }
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(
      t("saved", { name: visitTypeText(tVisitTypes, values.code).name }),
    );
    setOpen(false);
    if (!visitType) form.reset(defaults);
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
      title={visitType ? t("editTitle", { name: name! }) : t("add")}
      trigger={<EditTrigger addLabel={t("add")} name={name} />}
    >
      <Field
        error={errors.code?.message}
        hint={visitType ? t("codeFixedHint") : t("codeHint")}
        id="visit-type-code"
        label={t("code")}
      >
        {(control) => (
          <Input
            autoComplete="off"
            className="font-mono"
            readOnly={!!visitType}
            spellCheck={false}
            {...control}
            {...form.register("code")}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          error={errors.durationMin?.message}
          id="visit-type-duration"
          label={t("duration")}
        >
          {(control) => (
            <Input
              inputMode="numeric"
              max={480}
              min={5}
              step={5}
              type="number"
              {...control}
              {...form.register("durationMin", { valueAsNumber: true })}
            />
          )}
        </Field>
        <Field
          error={errors.bufferMin?.message}
          id="visit-type-buffer"
          label={t("buffer")}
        >
          {(control) => (
            <Input
              inputMode="numeric"
              max={120}
              min={0}
              step={5}
              type="number"
              {...control}
              {...form.register("bufferMin", { valueAsNumber: true })}
            />
          )}
        </Field>
        <Field
          error={errors.price?.message}
          id="visit-type-price"
          label={t("price")}
        >
          {(control) => (
            <Input
              autoComplete="off"
              inputMode="decimal"
              {...control}
              {...form.register("price")}
            />
          )}
        </Field>
      </div>
      <p className="text-muted-foreground -mt-2 text-sm">{t("bufferHint")}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          error={errors.roomType?.message}
          id="visit-type-room"
          label={t("roomType")}
        >
          {(control) => (
            <select
              className={selectClassName}
              {...control}
              {...form.register("roomType")}
            >
              {ROOM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {tAdmin(`roomTypes.${type}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          error={errors.requiredSpecializationId?.message}
          id="visit-type-specialization"
          label={t("specialization")}
        >
          {(control) => (
            <select
              className={selectClassName}
              {...control}
              {...form.register("requiredSpecializationId")}
            >
              <option value="">{t("anyDoctor")}</option>
              {specializations.map((specialization) => (
                <option key={specialization.id} value={specialization.id}>
                  {specializationLabel(tAdmin, specialization.code)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <CheckboxField
        checked={form.watch("active")}
        hint={t("activeHint")}
        id="visit-type-active"
        label={tAdmin("common.activeLabel")}
        onCheckedChange={(checked) =>
          form.setValue("active", checked, { shouldDirty: true })
        }
      />
    </FormDialog>
  );
}
