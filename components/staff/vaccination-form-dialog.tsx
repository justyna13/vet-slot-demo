"use client";

import { DateTime } from "luxon";
import { Syringe } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Field } from "@/components/forms/field";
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
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import { useZodForm } from "@/lib/use-zod-form";

const FIELDS = ["vaccineName", "administeredOn", "nextDueOn"] as const;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Records a vaccination (`POST /staff/vaccinations`). With a due date the
 * server also queues the reminder e-mail before it.
 */
export function VaccinationFormDialog({
  petId,
  petName,
}: {
  petId: string;
  petName: string;
}) {
  const t = useTranslations("staffPet");
  const tValidation = useTranslations("validation");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const today = DateTime.now().setZone(CLINIC_TIME_ZONE).toISODate()!;

  const schema = useMemo(
    () =>
      z
        .object({
          vaccineName: z.string().trim().min(1).max(100),
          administeredOn: z
            .string()
            .regex(isoDate)
            .refine((value) => value <= today, {
              message: tValidation("dateInFuture"),
            }),
          nextDueOn: z.string().refine((v) => v === "" || isoDate.test(v)),
        })
        .refine((v) => !v.nextDueOn || v.nextDueOn > v.administeredOn, {
          path: ["nextDueOn"],
          message: t("nextDueAfter"),
        }),
    [t, tValidation, today],
  );
  const defaults = { vaccineName: "", administeredOn: today, nextDueOn: "" };
  const form = useZodForm(schema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    try {
      await api.post("/staff/vaccinations", {
        body: {
          petId,
          vaccineName: values.vaccineName,
          administeredOn: values.administeredOn,
          nextDueOn: values.nextDueOn || null,
        },
      });
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(t("vaccinationSaved", { name: values.vaccineName }));
    form.reset(defaults);
    setOpen(false);
    router.refresh();
  });

  return (
    <Dialog
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset(defaults);
          setFormError("");
        }
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Syringe aria-hidden className="size-4" />
          {t("addVaccination")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("vaccinationTitle", { name: petName })}</DialogTitle>
          <DialogDescription>{t("vaccinationText")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={submit}>
          <Field
            error={errors.vaccineName?.message}
            id="vaccine-name"
            label={t("vaccineName")}
          >
            {(control) => (
              <Input
                autoComplete="off"
                {...control}
                {...form.register("vaccineName")}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              error={errors.administeredOn?.message}
              id="vaccine-administered"
              label={t("administeredOn")}
            >
              {(control) => (
                <Input
                  max={today}
                  type="date"
                  {...control}
                  {...form.register("administeredOn")}
                />
              )}
            </Field>
            <Field
              error={errors.nextDueOn?.message}
              hint={t("nextDueHint")}
              id="vaccine-next-due"
              label={t("nextDueOn")}
              optional
            >
              {(control) => (
                <Input
                  type="date"
                  {...control}
                  {...form.register("nextDueOn")}
                />
              )}
            </Field>
          </div>
          {formError && (
            <p className="text-destructive text-sm font-medium" role="alert">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button
              onClick={() => setOpen(false)}
              type="button"
              variant="outline"
            >
              {t("cancel")}
            </Button>
            <Button disabled={isSubmitting} type="submit">
              {isSubmitting ? t("saving") : t("saveVaccination")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
