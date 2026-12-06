import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";

/** "Active" / "Inactive" status of a doctor, room or visit type. */
export function ActiveBadge({ active }: { active: boolean }) {
  const t = useTranslations("admin.common");
  return (
    <Badge className="shrink-0" variant={active ? "secondary" : "outline"}>
      {t(active ? "active" : "inactive")}
    </Badge>
  );
}
