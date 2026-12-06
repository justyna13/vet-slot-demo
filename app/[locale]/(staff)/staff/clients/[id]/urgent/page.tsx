import { ArrowLeft } from "lucide-react";
import { DateTime } from "luxon";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { PageHeader } from "@/components/layout/page-header";
import { clientDisplayName } from "@/components/staff/client-list";
import { UrgentVisitForm } from "@/components/staff/urgent-visit-form";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireStaffActor } from "@/lib/page-auth";
import { getPublicBookingRules, listBookingOptions } from "@/server/catalog";
import { getClientCard } from "@/server/clients";
import { ApiError } from "@/server/http/errors";

type UrgentPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const prefillSchema = z.object({
  pet: z.string().optional().catch(undefined),
});

/** Urgent visit for a client's pet (plan 7.6, `POST /staff/appointments/urgent`). */
export default async function UrgentPage({
  params,
  searchParams,
}: UrgentPageProps) {
  const { id } = await params;
  const { pet } = prefillSchema.parse(await searchParams);
  const { actor } = await requireStaffActor(`/staff/clients/${id}/urgent`);
  const [client, rules, options, t] = await Promise.all([
    getClientCard(id, actor).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }),
    getPublicBookingRules(),
    listBookingOptions(),
    getTranslations("staffUrgent"),
  ]);
  if (client.pets.length === 0) notFound();

  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-4">
        <Link
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2"
          href={`/staff/clients/${id}`}
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t("backToClient")}
        </Link>
        <PageHeader
          description={t("intro")}
          title={t("title", { name: clientDisplayName(client) })}
        />
      </div>
      <UrgentVisitForm
        bookingHorizonDays={rules.bookingHorizonDays}
        clientId={client.id}
        doctors={options.doctors}
        initialPetId={pet}
        pets={client.pets}
        today={DateTime.now().setZone(CLINIC_TIME_ZONE).toISODate()!}
        visitTypes={options.visitTypes}
      />
    </div>
  );
}
