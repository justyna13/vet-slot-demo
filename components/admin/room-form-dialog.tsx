"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Field, selectClassName } from "@/components/forms/field";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import {
  ROOM_TYPES,
  roomFormSchema,
  type AdminRoom,
} from "@/lib/schemas/admin";
import { useZodForm } from "@/lib/use-zod-form";

import { CheckboxField } from "./checkbox-field";
import { EditTrigger } from "./edit-trigger";
import { FormDialog } from "./form-dialog";

const FIELDS = ["name", "type"] as const;

/** Adds a room, or edits one when `room` is given. */
export function RoomFormDialog({ room }: { room?: AdminRoom }) {
  const t = useTranslations("admin.rooms");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const defaults = {
    name: room?.name ?? "",
    type: room?.type ?? "consultation",
    active: room?.active ?? true,
  };
  const form = useZodForm(roomFormSchema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    try {
      if (room) {
        await api.patch(`/admin/rooms/${room.id}`, { body: values });
      } else {
        await api.post("/admin/rooms", { body: values });
      }
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
      return;
    }
    toast.success(t("saved", { name: values.name }));
    setOpen(false);
    if (!room) form.reset(defaults);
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
      title={room ? t("editTitle", { name: room.name }) : t("add")}
      trigger={<EditTrigger addLabel={t("add")} name={room?.name} />}
    >
      <Field error={errors.name?.message} id="room-name" label={t("name")}>
        {(control) => (
          <Input autoComplete="off" {...control} {...form.register("name")} />
        )}
      </Field>
      <Field
        error={errors.type?.message}
        hint={t("typeHint")}
        id="room-type"
        label={t("type")}
      >
        {(control) => (
          <select
            className={selectClassName}
            {...control}
            {...form.register("type")}
          >
            {ROOM_TYPES.map((type) => (
              <option key={type} value={type}>
                {tAdmin(`roomTypes.${type}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <CheckboxField
        checked={form.watch("active")}
        hint={t("activeHint")}
        id="room-active"
        label={tAdmin("common.activeLabel")}
        onCheckedChange={(checked) =>
          form.setValue("active", checked, { shouldDirty: true })
        }
      />
    </FormDialog>
  );
}
