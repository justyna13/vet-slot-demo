"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ApiClientError } from "@/lib/api-client";
import { isUiErrorCode } from "@/lib/api-errors";
import { useApiErrorMessage } from "@/lib/i18n-errors";

/**
 * One-click data export (plan 7.8): downloads the JSON file without a
 * password prompt. Fetched, not linked, so errors (e.g. the hourly limit)
 * appear as a message instead of a JSON page.
 */
export function DataExportButton() {
  const t = useTranslations("account");
  const apiErrorMessage = useApiErrorMessage();
  const [pending, setPending] = useState(false);

  const download = async () => {
    setPending(true);
    try {
      const response = await fetch("/api/v1/me/data-export", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => undefined);
        const code = body?.error?.code;
        throw new ApiClientError(
          response.status,
          isUiErrorCode(code) ? code : "UNKNOWN",
          "Export failed.",
        );
      }
      const name =
        response.headers
          .get("content-disposition")
          ?.match(/filename="([^"]+)"/)?.[1] ?? "vetslot-data.json";
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t("exportDone"));
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error instanceof ApiClientError
            ? error
            : new ApiClientError(0, "NETWORK_ERROR", "Network request failed."),
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Button disabled={pending} onClick={download} variant="outline">
      <Download aria-hidden className="size-4" />
      {t("exportButton")}
    </Button>
  );
}
