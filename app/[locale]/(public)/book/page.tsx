import { Plus } from "lucide-react";
import { DateTime } from "luxon";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { PetFormDialog } from "@/components/account/pet-form-dialog";
import { BookingWizard } from "@/components/booking/booking-wizard";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireClientActor } from "@/lib/page-auth";
import { petSchema } from "@/server/api/schemas";
import {
  listClientAppointments,
  listMineQuerySchema,
} from "@/server/appointments";
import { getPublicBookingRules, listBookingOptions } from "@/server/catalog";
import { getOwnProfile } from "@/server/clients";
import { listOwnPets } from "@/server/pets";

type BookPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const prefillSchema = z.object({
  pet: z.string().optional().catch(undefined),
  service: z.string().optional().catch(undefined),
});

/** Booking wizard (plan FR-C3, section 11); writes go to `POST /appointments`. */
export default async function BookPage({ searchParams }: BookPageProps) {
  const prefill = prefillSchema.parse(await searchParams);
  const { actor } = await requireClientActor("/book");
  const [t, profile, pets, active, rules, options] = await Promise.all([
    getTranslations("booking"),
    getOwnProfile(actor),
    listOwnPets(actor).then((rows) => z.array(petSchema).parse(rows)),
    listClientAppointments(
      actor,
      listMineQuerySchema.parse({ scope: "upcoming", pageSize: 1 }),
    ),
    getPublicBookingRules(),
    listBookingOptions(),
  ]);

  // The same checks as the API (plan 7.3), shown before the wizard starts.
  const blocker = !profile.emailVerified
    ? { key: "email", href: "/verify-email" }
    : !profile.profileComplete
      ? { key: "profile", href: "/account/profile" }
      : active.total >= rules.maxActiveAppointments
        ? { key: "limit", href: "/account/appointments" }
        : null;
  const today = DateTime.now().setZone(CLINIC_TIME_ZONE);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-10 sm:px-6 sm:py-14">
      <PageHeader description={t("intro")} title={t("title")} />

      {blocker ? (
        <Alert>
          <AlertTitle>{t(`blocked.${blocker.key}.title`)}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              {t(`blocked.${blocker.key}.text`, {
                max: rules.maxActiveAppointments,
              })}
            </p>
            <Link
              className={buttonVariants({ size: "sm" })}
              href={blocker.href}
            >
              {t(`blocked.${blocker.key}.action`)}
            </Link>
          </AlertDescription>
        </Alert>
      ) : pets.length === 0 ? (
        <EmptyState
          action={
            <PetFormDialog
              trigger={
                <Button>
                  <Plus aria-hidden className="size-4" />
                  {t("addPet")}
                </Button>
              }
            />
          }
          description={t("noPetsText")}
          title={t("noPetsTitle")}
        />
      ) : (
        <BookingWizard
          cancellationWindowH={rules.cancellationWindowH}
          doctors={options.doctors}
          initialPetId={prefill.pet}
          initialVisitTypeId={prefill.service}
          maxDate={today.plus({ days: rules.bookingHorizonDays }).toISODate()!}
          minDate={today.toISODate()!}
          now={today.toJSDate()}
          pets={pets}
          visitTypes={options.visitTypes}
        />
      )}
    </div>
  );
}
