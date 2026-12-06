import { CalendarPlus, Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { AppointmentRow } from "@/components/account/appointment-row";
import { PetFormDialog } from "@/components/account/pet-form-dialog";
import { PetList } from "@/components/account/pet-list";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireClientActor } from "@/lib/page-auth";
import {
  clientAppointmentDetailsSchema,
  petSchema,
} from "@/server/api/schemas";
import {
  listClientAppointments,
  listMineQuerySchema,
} from "@/server/appointments";
import { getOwnProfile } from "@/server/clients";
import { listOwnPets } from "@/server/pets";

export default async function AccountPage() {
  const { actor, session } = await requireClientActor("/account");
  const now = new Date();
  const [t, profile, pets, upcoming] = await Promise.all([
    getTranslations("account"),
    getOwnProfile(actor),
    listOwnPets(actor).then((rows) => z.array(petSchema).parse(rows)),
    listClientAppointments(
      actor,
      listMineQuerySchema.parse({
        status: "confirmed",
        from: now.toISOString(),
        pageSize: 100,
      }),
    ),
  ]);
  // The list is newest first; the dashboard shows the nearest visits.
  const nextVisits = z
    .array(clientAppointmentDetailsSchema)
    .parse(upcoming.items)
    .reverse()
    .slice(0, 3);

  return (
    <div className="space-y-10">
      <PageHeader
        actions={
          <Link className={buttonVariants()} href="/book">
            <CalendarPlus aria-hidden className="size-4" />
            {t("bookVisit")}
          </Link>
        }
        description={t("dashboardIntro")}
        title={t("greeting", { name: profile.firstName ?? session.user.name })}
      />

      {(!profile.emailVerified || !profile.profileComplete) && (
        <div className="space-y-3">
          {!profile.emailVerified && (
            <Alert>
              <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {t("emailUnverified")}
                <Link
                  className="text-primary font-medium underline"
                  href="/verify-email"
                >
                  {t("emailUnverifiedAction")}
                </Link>
              </AlertDescription>
            </Alert>
          )}
          {!profile.profileComplete && (
            <Alert>
              <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {t("profileIncomplete")}
                <Link
                  className="text-primary font-medium underline"
                  href="/account/profile"
                >
                  {t("profileIncompleteAction")}
                </Link>
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      <section aria-labelledby="upcoming-title" className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold" id="upcoming-title">
            {t("upcomingTitle")}
          </h2>
          <Link
            className="text-primary text-sm font-medium underline-offset-4 hover:underline"
            href="/account/appointments"
          >
            {t("allAppointments")}
          </Link>
        </div>
        {nextVisits.length > 0 ? (
          <ul className="divide-y border-y">
            {nextVisits.map((visit) => (
              <li key={visit.id}>
                <AppointmentRow appointment={visit} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {t("upcomingEmpty")}
          </p>
        )}
      </section>

      <section aria-labelledby="pets-title" className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-semibold" id="pets-title">
            {t("petsTitle")}
          </h2>
          {pets.length > 0 && (
            <PetFormDialog
              trigger={
                <Button size="sm" variant="ghost">
                  <Plus aria-hidden className="size-4" />
                  {t("addPet")}
                </Button>
              }
            />
          )}
        </div>
        {pets.length > 0 ? (
          <PetList now={now} pets={pets} />
        ) : (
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
            description={t("petsEmptyText")}
            title={t("petsEmptyTitle")}
          />
        )}
      </section>
    </div>
  );
}
