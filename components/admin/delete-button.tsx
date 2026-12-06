"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { api, ApiClientError } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/i18n-errors";

type DeleteButtonProps = {
  /** e.g. `/admin/rooms/<id>` */
  path: `/${string}`;
  /** Shown in the button's accessible name and the messages. */
  name: string;
  description: string;
  /** For `409 IN_USE`: why it cannot go and what to do instead. */
  inUseMessage?: string;
};

/** Deletes a configuration row after a confirmation. */
export function DeleteButton({
  path,
  name,
  description,
  inUseMessage,
}: DeleteButtonProps) {
  const t = useTranslations("admin.common");
  const router = useRouter();
  const apiErrorMessage = useApiErrorMessage();

  return (
    <ConfirmDialog
      confirmLabel={t("delete")}
      description={description}
      onConfirm={async () => {
        try {
          await api.delete(path);
        } catch (error) {
          if (
            inUseMessage &&
            error instanceof ApiClientError &&
            error.code === "IN_USE"
          ) {
            return inUseMessage;
          }
          return apiErrorMessage(error);
        }
        toast.success(t("deleted", { name }));
        router.refresh();
      }}
      title={t("deleteTitle", { name })}
      trigger={
        <Button
          aria-label={t("deleteNamed", { name })}
          size="icon"
          title={t("delete")}
          variant="ghost"
        >
          <Trash2 aria-hidden className="size-4" />
        </Button>
      }
    />
  );
}
