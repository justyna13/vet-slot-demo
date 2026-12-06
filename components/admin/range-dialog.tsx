"use client";

import { DateTime } from "luxon";
import { AlertTriangle } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Link, useRouter } from "@/i18n/navigation";
import { instantsToRange, rangeToInstants } from "@/lib/admin-schedule";
import { api } from "@/lib/api-client";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import {
  rangeFormSchema,
  type AdminRange,
  type AffectedAppointment,
} from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";

import { CheckboxField } from "./checkbox-field";
import { EditTrigger } from "./edit-trigger";
import { FormDialog } from "./form-dialog";

const FIELDS = ["reason"] as const;

const KINDS = {
  timeOff: { path: "/admin/time-off", resourceKey: "doctorId" },
  roomBlock: { path: "/admin/room-blocks", resourceKey: "roomId" },
} as const;

type RangeDialogProps = {
  kind: keyof typeof KINDS;
  /** Doctors (time off) or rooms (room block) to choose from. */
  resources: { id: string; name: string }[];
  entry?: AdminRange;
  /** Accessible name of the edit button, e.g. the doctor and dates. */
  entryLabel?: string;
};

/**
 * Adds or edits a doctor's time off or a room block, typed in clinic time.
 * Booked visits are not moved: after saving, the dialog lists the confirmed
 * visits the new range overlaps, with links to move them in the calendar.
 */
export function RangeDialog({
  kind,
  resources,
  entry,
  entryLabel,
}: RangeDialogProps) {
  const t = useTranslations(`admin.${kind}`);
  const tSchedule = useTranslations("admin.schedule");
  const format = useFormatter();
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [affected, setAffected] = useState<AffectedAppointment[] | null>(null);

  const schema = useMemo(
    () =>
      rangeFormSchema
        .refine((v) => v.allDay || /^\d{2}:\d{2}$/.test(v.startTime), {
          path: ["startTime"],
          message: tSchedule("timeRequired"),
        })
        .refine((v) => v.allDay || /^\d{2}:\d{2}$/.test(v.endTime), {
          path: ["endTime"],
          message: tSchedule("timeRequired"),
        })
        .refine(
          (v) => {
            const range = rangeToInstants(v);
            return !range || range.endsAt > range.startsAt;
          },
          { path: ["endDate"], message: tSchedule("endAfterStart") },
        ),
    [tSchedule],
  );
  const today = DateTime.now().setZone(CLINIC_TIME_ZONE).toISODate()!;
  const defaults = entry
    ? {
        resourceId: entry.resourceId,
        reason: entry.reason,
        ...instantsToRange(entry.startsAt, entry.endsAt),
      }
    : {
        resourceId: resources[0]?.id ?? "",
        allDay: true,
        startDate: today,
        startTime: "08:00",
        endDate: today,
        endTime: "16:00",
        reason: "",
      };
  const form = useZodForm(schema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;
  const allDay = form.watch("allDay");

  const close = () => {
    setOpen(false);
    setAffected(null);
    form.reset(defaults);
    setFormError("");
  };

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    const range = rangeToInstants(values);
    if (!range) {
      setFormError(tSchedule("invalidDate"));
      return;
    }
    const { path, resourceKey } = KINDS[kind];
    let result: { affectedAppointments: AffectedAppointment[] };
    try {
      result = entry
        ? await api.patch(`${path}/${entry.id}`, {
            body: { ...range, reason: values.reason },
          })
        : await api.post(path, {
            body: {
              ...range,
              reason: values.reason,
              [resourceKey]: values.resourceId,
            },
          });
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(t("saved"));
    router.refresh();
    if (result.affectedAppointments.length > 0) {
      setAffected(result.affectedAppointments);
    } else {
      close();
    }
  });

  const trigger = (
    <EditTrigger addLabel={t("add")} name={entry ? entryLabel : undefined} />
  );

  if (affected) {
    return (
      <Dialog onOpenChange={(next) => !next && close()} open={open}>
        <DialogTrigger asChild>{trigger}</DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle aria-hidden className="text-destructive size-5" />
              {tSchedule("affectedTitle", { count: affected.length })}
            </DialogTitle>
            <DialogDescription>{tSchedule("affectedText")}</DialogDescription>
          </DialogHeader>
          <ul className="divide-y rounded-md border">
            {affected.map((appointment) => (
              <li key={appointment.id}>
                <Link
                  className="hover:bg-accent focus-visible:ring-ring block px-3 py-2 text-sm outline-none focus-visible:ring-2"
                  href={`/staff/appointments/${appointment.id}`}
                >
                  {format.dateTimeRange(
                    new Date(appointment.startsAt),
                    new Date(appointment.endsAt),
                    { dateStyle: "medium", timeStyle: "short" },
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={close}>{tSchedule("affectedClose")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <FormDialog
      formError={formError}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      onSubmit={submit}
      open={open}
      submitting={isSubmitting}
      title={entry ? t("editTitle") : t("add")}
      description={tSchedule("rangeText")}
      trigger={trigger}
    >
      <Field
        error={errors.resourceId?.message}
        hint={entry ? t("resourceFixed") : undefined}
        id={`${kind}-resource`}
        label={t("resource")}
      >
        {(control) =>
          entry ? (
            <Input
              readOnly
              value={
                resources.find((r) => r.id === entry.resourceId)?.name ?? ""
              }
              {...control}
            />
          ) : (
            <select
              className={selectClassName}
              {...control}
              {...form.register("resourceId")}
            >
              {resources.map((resource) => (
                <option key={resource.id} value={resource.id}>
                  {resource.name}
                </option>
              ))}
            </select>
          )
        }
      </Field>
      <CheckboxField
        checked={allDay}
        id={`${kind}-all-day`}
        label={tSchedule("allDay")}
        onCheckedChange={(checked) =>
          form.setValue("allDay", checked, { shouldDirty: true })
        }
      />
      <div className="grid grid-cols-2 gap-4">
        <Field
          error={errors.startDate?.message}
          id={`${kind}-start-date`}
          label={allDay ? tSchedule("firstDay") : tSchedule("startDate")}
        >
          {(control) => (
            <Input type="date" {...control} {...form.register("startDate")} />
          )}
        </Field>
        {!allDay && (
          <Field
            error={errors.startTime?.message}
            id={`${kind}-start-time`}
            label={tSchedule("from")}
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
        )}
        <Field
          error={errors.endDate?.message}
          id={`${kind}-end-date`}
          label={allDay ? tSchedule("lastDay") : tSchedule("endDate")}
        >
          {(control) => (
            <Input type="date" {...control} {...form.register("endDate")} />
          )}
        </Field>
        {!allDay && (
          <Field
            error={errors.endTime?.message}
            id={`${kind}-end-time`}
            label={tSchedule("to")}
          >
            {(control) => (
              <Input
                step={300}
                type="time"
                {...control}
                {...form.register("endTime")}
              />
            )}
          </Field>
        )}
      </div>
      <Field
        error={errors.reason?.message}
        hint={tSchedule("reasonHint")}
        id={`${kind}-reason`}
        label={tSchedule("reason")}
      >
        {(control) => (
          <Input autoComplete="off" {...control} {...form.register("reason")} />
        )}
      </Field>
    </FormDialog>
  );
}
