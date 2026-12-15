"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { ApiClientError } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";
import { deleteOwnPet } from "@/lib/api/client";

export function DeletePetButton({
  pet,
}: {
  pet: { id: string; name: string };
}) {
  const t = useTranslations("account");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();

  const remove = async () => {
    try {
      await deleteOwnPet(pet.id);
    } catch (error) {
      return error instanceof ApiClientError &&
        error.code === "CONFLICTS_PRESENT"
        ? t("deletePetBlocked", { name: pet.name })
        : apiErrorMessage(error);
    }
    toast.success(t("petDeleted", { name: pet.name }));
    router.replace("/account/pets");
    router.refresh();
  };

  return (
    <ConfirmDialog
      confirmLabel={t("deletePetConfirm")}
      description={t("deletePetText")}
      onConfirm={remove}
      title={t("deletePetTitle", { name: pet.name })}
      trigger={
        <Button variant="outline">
          <Trash2 aria-hidden className="size-4" />
          {t("deletePet")}
        </Button>
      }
    />
  );
}
