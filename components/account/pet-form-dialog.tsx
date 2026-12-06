"use client";

import { DateTime } from "luxon";
import { useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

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
import { Textarea } from "@/components/ui/textarea";
import { PetSex, PetSpecies } from "@/generated/prisma/enums";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import {
  useApiErrorMessage,
  useApplyApiValidationErrors,
} from "@/lib/i18n-errors";
import { birthDateSchema, createPetSchema } from "@/lib/schemas/pet";
import { useZodForm } from "@/lib/use-zod-form";

export type PetFormValues = {
  id: string;
  name: string;
  species: PetSpecies;
  breed: string | null;
  sex: PetSex;
  birthDate: string | null;
  notes: string | null;
};

type PetFormDialogProps = {
  trigger: ReactNode;
  /** Without a pet the dialog adds one. */
  pet?: PetFormValues;
  /** Reception: the client the pet belongs to; uses the staff endpoints. */
  staffClientId?: string;
};

const FIELDS = [
  "name",
  "species",
  "breed",
  "sex",
  "birthDate",
  "notes",
] as const;

/**
 * Add or edit a pet; the same checks as `POST /pets` and `PATCH /pets/{id}`
 * (or their staff versions when `staffClientId` is given).
 */
export function PetFormDialog({
  trigger,
  pet,
  staffClientId,
}: PetFormDialogProps) {
  const t = useTranslations("account");
  const tValidation = useTranslations("validation");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();
  const applyValidationErrors = useApplyApiValidationErrors();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState("");

  // Form fields hold strings; empty optional fields are sent as null.
  const schema = useMemo(() => {
    const today = DateTime.now().setZone("Europe/Warsaw").toISODate()!;
    return z.object({
      name: createPetSchema.shape.name,
      species: createPetSchema.shape.species,
      breed: z.string().trim().max(100),
      sex: z.enum(PetSex),
      birthDate: z
        .string()
        .refine(
          (value) => value === "" || birthDateSchema.safeParse(value).success,
        )
        .refine((value) => value === "" || value <= today, {
          message: tValidation("dateInFuture"),
        }),
      notes: z.string().trim().max(1000),
    });
  }, [tValidation]);

  const defaults = {
    name: pet?.name ?? "",
    species: pet?.species ?? ("" as PetSpecies),
    breed: pet?.breed ?? "",
    sex: pet?.sex ?? PetSex.unknown,
    birthDate: pet?.birthDate ?? "",
    notes: pet?.notes ?? "",
  };
  const form = useZodForm(schema, { defaultValues: defaults });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFormError("");
    const body = {
      name: values.name,
      species: values.species,
      sex: values.sex,
      breed: values.breed || null,
      notes: values.notes || null,
    };
    try {
      if (pet) {
        await api.patch(
          staffClientId ? `/staff/pets/${pet.id}` : `/pets/${pet.id}`,
          {
            body: { ...body, birthDate: values.birthDate || null },
          },
        );
        toast.success(t("petSaved"));
      } else {
        await api.post(
          staffClientId ? `/staff/clients/${staffClientId}/pets` : "/pets",
          {
            body: { ...body, birthDate: values.birthDate || undefined },
          },
        );
        toast.success(t("petAdded", { name: values.name }));
        form.reset(defaults);
      }
      setOpen(false);
      router.refresh();
    } catch (error) {
      if (!applyValidationErrors(error, form.setError, FIELDS)) {
        setFormError(apiErrorMessage(error));
      }
    }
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
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {pet
              ? t("petFormEditTitle", { name: pet.name })
              : t("petFormAddTitle")}
          </DialogTitle>
          <DialogDescription>{t("petsPageIntro")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={submit}>
          <Field
            error={errors.name?.message}
            id="pet-name"
            label={t("nameLabel")}
          >
            {(control) => (
              <Input
                autoComplete="off"
                {...control}
                {...form.register("name")}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              error={errors.species?.message}
              id="pet-species"
              label={t("speciesLabel")}
            >
              {(control) => (
                <select
                  className={selectClassName}
                  {...control}
                  {...form.register("species")}
                >
                  <option disabled value="">
                    {t("speciesPlaceholder")}
                  </option>
                  {Object.values(PetSpecies).map((species) => (
                    <option key={species} value={species}>
                      {t(`species.${species}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              error={errors.sex?.message}
              id="pet-sex"
              label={t("sexLabel")}
            >
              {(control) => (
                <select
                  className={selectClassName}
                  {...control}
                  {...form.register("sex")}
                >
                  {Object.values(PetSex).map((sex) => (
                    <option key={sex} value={sex}>
                      {t(`sex.${sex}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              error={errors.breed?.message}
              id="pet-breed"
              label={t("breedLabel")}
              optional
            >
              {(control) => (
                <Input
                  autoComplete="off"
                  {...control}
                  {...form.register("breed")}
                />
              )}
            </Field>
            <Field
              error={errors.birthDate?.message}
              id="pet-birth-date"
              label={t("birthDateLabel")}
              optional
            >
              {(control) => (
                <Input
                  type="date"
                  {...control}
                  {...form.register("birthDate")}
                />
              )}
            </Field>
          </div>
          <Field
            error={errors.notes?.message}
            hint={t("notesHint")}
            id="pet-notes"
            label={t("notesLabel")}
            optional
          >
            {(control) => (
              <Textarea rows={3} {...control} {...form.register("notes")} />
            )}
          </Field>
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
              {isSubmitting ? t("saving") : t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
