import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { NotActivatedBadge } from "./not-activated-badge";

type ClientListProps = {
  clients: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    phone: string | null;
    activated: boolean;
    petCount: number;
  }[];
};

/** "Kowalska Anna", or the e-mail when the client gave no name. */
export function clientDisplayName(client: {
  firstName: string | null;
  lastName: string | null;
  email: string;
}) {
  const name = [client.lastName, client.firstName].filter(Boolean).join(" ");
  return name || client.email;
}

/** Search results as one list of links; the whole row opens the card. */
export function ClientList({ clients }: ClientListProps) {
  const t = useTranslations("staffClients");
  return (
    <ul className="divide-y rounded-xl border">
      {clients.map((client) => (
        <li key={client.id}>
          <Link
            className="hover:bg-accent/60 focus-visible:ring-ring flex items-center gap-4 px-4 py-3 outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:ring-2 focus-visible:ring-inset"
            href={`/staff/clients/${client.id}`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">
                  {clientDisplayName(client)}
                </span>
                {!client.activated && <NotActivatedBadge />}
              </span>
              <span className="text-muted-foreground block truncate text-sm">
                {[client.email, client.phone].filter(Boolean).join(", ")}
              </span>
            </span>
            <span className="text-muted-foreground shrink-0 text-sm">
              {t("petCount", { count: client.petCount })}
            </span>
            <ChevronRight
              aria-hidden
              className="text-muted-foreground size-5 shrink-0"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
