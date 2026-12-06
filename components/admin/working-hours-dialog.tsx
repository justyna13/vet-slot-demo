"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Field, selectClassName } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { weekdayDate } from "@/lib/admin-schedule";
import { api, ApiClientError } from "@/lib/api-client";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import {
  WEEKDAYS,
  workingHoursFormSchema,
  type AdminWorkingHours,
} from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";

import { EditTrigger } from "./edit-trigger";
import { FormDialog } from "./form-dialog";

const FIELDS = ["weekday", "startTime", "endTime"] as const;

/**
 * Adds an interval of working hours for one doctor and weekday, or edits
 * `interval`. Intervals of one day must not overlap (`409`).
 */
export function WorkingHoursDialog({
  doctorId,
  weekday,
  interval,
}: {
  doctorId: string;
  weekday: number;
  interval?: AdminWorkingHours;
}) {
  const t = useTranslations("admin.schedule");
  const format = useFormatter();
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const schema = useMemo(
    () =>
      workingHoursFormSchema.refine((v) => v.endTime > v.startTime, {
        path: ["endTime"],
        message: t("endAfterStart"),
      }),
    [t],
  );
  const defaults = {
    weekday: interval?.weekday ?? weekday,
    startTime: interval?.startTime ?? "08:00",
    endTime: interval?.endTime ?? "16:00",
  };
  const form = useZodForm(schema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;
  const dayName = (day: number) =>
    format.dateTime(weekdayDate(day), { weekday: "long", timeZone: "UTC" });
  const label = interval
    ? `${dayName(interval.weekday)} ${interval.startTime}–${interval.endTime}`
    : undefined;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    try {
      if (interval) {
        await api.patch(`/admin/working-hours/${interval.id}`, {
          body: values,
        });
      } else {
        await api.post("/admin/working-hours", {
          body: { ...values, doctorId },
        });
      }
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        error.code === "CONFLICTS_PRESENT"
      ) {
        setFormError(t("hoursOverlap"));
      } else if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(t("hoursSaved"));
    setOpen(false);
    if (!interval) form.reset(defaults);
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
      title={
        interval
          ? t("editHours")
          : t("addHoursTitle", { day: dayName(weekday) })
      }
      description={t("hoursText")}
      trigger={
        interval ? (
          <EditTrigger addLabel="" name={label} />
        ) : (
          <Button
            aria-label={t("addHoursFor", { day: dayName(weekday) })}
            size="sm"
            variant="outline"
          >
            {t("addHours")}
          </Button>
        )
      }
    >
      {interval && (
        <Field
          error={errors.weekday?.message}
          id="hours-weekday"
          label={t("weekday")}
        >
          {(control) => (
            <select
              className={selectClassName}
              {...control}
              {...form.register("weekday", { valueAsNumber: true })}
            >
              {WEEKDAYS.map((day) => (
                <option key={day} value={day}>
                  {dayName(day)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Field
          error={errors.startTime?.message}
          id="hours-start"
          label={t("from")}
        >
          {(control) => (
            <Input
              step={300}
              type="time"
              {...control}
              {...form.register("startTime")}
            />
          )}
        </Field>
        <Field error={errors.endTime?.message} id="hours-end" label={t("to")}>
          {(control) => (
            <Input
              step={300}
              type="time"
              {...control}
              {...form.register("endTime")}
            />
          )}
        </Field>
      </div>
    </FormDialog>
  );
}
