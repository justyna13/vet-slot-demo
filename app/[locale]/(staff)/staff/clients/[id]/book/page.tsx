import { AlertTriangle, ArrowLeft } from "lucide-react";
import { DateTime } from "luxon";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { BookingWizard } from "@/components/booking/booking-wizard";
import { PageHeader } from "@/components/layout/page-header";
import { clientDisplayName } from "@/components/staff/client-list";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireStaffActor } from "@/lib/page-auth";
import { getPublicBookingRules, listBookingOptions } from "@/server/catalog";
import { getClientCard } from "@/server/clients";
import { ApiError } from "@/server/http/errors";

type StaffBookPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const prefillSchema = z.object({
  pet: z.string().optional().catch(undefined),
});

/** Reception books a normal visit for a client's pet (`POST /staff/appointments`). */
export default async function StaffBookPage({
  params,
  searchParams,
}: StaffBookPageProps) {
  const { id } = await params;
  const { pet } = prefillSchema.parse(await searchParams);
  const { actor } = await requireStaffActor(`/staff/clients/${id}/book`);
  const [client, rules, options, t] = await Promise.all([
    getClientCard(id, actor).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }),
    getPublicBookingRules(),
    listBookingOptions(),
    getTranslations("staffBooking"),
  ]);
  // A staff-created client without pets gets one on the card first.
  if (client.pets.length === 0) notFound();
  const today = DateTime.now().setZone(CLINIC_TIME_ZONE);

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
          actions={
            <Link
              className={buttonVariants({ variant: "outline" })}
              href={`/staff/clients/${id}/urgent${pet ? `?pet=${pet}` : ""}`}
            >
              <AlertTriangle aria-hidden className="size-4" />
              {t("urgentInstead")}
            </Link>
          }
          description={t("intro")}
          title={t("title", { name: clientDisplayName(client) })}
        />
      </div>
      <BookingWizard
        cancellationWindowH={rules.cancellationWindowH}
        doctors={options.doctors}
        initialPetId={pet}
        maxDate={today.plus({ days: rules.bookingHorizonDays }).toISODate()!}
        minDate={today.toISODate()!}
        now={today.toJSDate()}
        pets={client.pets}
        staff={{ clientId: client.id }}
        visitTypes={options.visitTypes}
      />
    </div>
  );
}
