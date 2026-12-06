import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";

/**
 * Staff-created account the client has not activated yet (no password,
 * no Google sign-in): reminders still go out, but the client cannot log in.
 */
export function NotActivatedBadge() {
  const t = useTranslations("staffClients");
  return (
    <Badge className="shrink-0" variant="outline">
      {t("notActivated")}
    </Badge>
  );
}
