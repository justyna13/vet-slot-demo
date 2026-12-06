"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";

/** Irreversible: anonymises the account and ends every session (plan 7.8). */
export function DeleteAccountButton() {
  const t = useTranslations("account");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();

  const remove = async () => {
    try {
      await api.delete("/me");
    } catch (error) {
      return apiErrorMessage(error);
    }
    toast.success(t("accountDeleted"));
    router.replace("/");
    router.refresh();
  };

  return (
    <ConfirmDialog
      confirmLabel={t("deleteConfirm")}
      description={t("deleteDialogText")}
      onConfirm={remove}
      title={t("deleteDialogTitle")}
      trigger={<Button variant="destructive">{t("deleteButton")}</Button>}
    />
  );
}
