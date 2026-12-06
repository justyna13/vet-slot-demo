import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Status = "confirmed" | "completed" | "cancelled" | "no_show";

const styles: Record<Status, string> = {
  confirmed: "bg-primary/12 text-primary border-primary/25",
  completed: "bg-secondary text-secondary-foreground border-transparent",
  cancelled: "bg-muted text-muted-foreground border-transparent",
  no_show: "bg-destructive/10 text-destructive border-destructive/25",
};

export function AppointmentStatus({ status }: { status: Status }) {
  const t = useTranslations("account");
  return (
    <Badge className={cn("font-medium", styles[status])} variant="outline">
      {t(`status.${status}`)}
    </Badge>
  );
}
