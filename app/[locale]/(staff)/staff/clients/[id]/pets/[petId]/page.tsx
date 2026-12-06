import { AlertTriangle, ArrowLeft, CalendarPlus, Pencil } from "lucide-react";
import { DateTime } from "luxon";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { AppointmentList } from "@/components/account/appointment-list";
import { PetFormDialog } from "@/components/account/pet-form-dialog";
import { PetSummary } from "@/components/account/pet-summary";
import { VaccinationTable } from "@/components/account/vaccination-table";
import { PageHeader } from "@/components/layout/page-header";
import { VaccinationFormDialog } from "@/components/staff/vaccination-form-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireStaffActor } from "@/lib/page-auth";
import { staffPetHistorySchema } from "@/server/api/schemas";
import { ApiError } from "@/server/http/errors";
import { getPetHistory } from "@/server/pets";

type StaffPetPageProps = {
  params: Promise<{ id: string; petId: string }>;
};

async function loadHistory(
  id: string,
  actor: Parameters<typeof getPetHistory>[1],
) {
  try {
    return staffPetHistorySchema.parse(await getPetHistory(id, actor));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

/** Past visits shown before "show older". */
const RECENT_PAST = 10;

/** One pet for reception: details, visits and vaccinations (audited). */
export default async function StaffPetPage({ params }: StaffPetPageProps) {
  const { id, petId } = await params;
  const { actor } = await requireStaffActor(
    `/staff/clients/${id}/pets/${petId}`,
  );
  const [{ pet, appointments, vaccinations }, t, tAccount, format] =
    await Promise.all([
      loadHistory(petId, actor),
      getTranslations("staffPet"),
      getTranslations("account"),
      getFormatter(),
    ]);
  // The URL names the owner; another client's pet is not found here.
  if (pet.clientId !== id) notFound();

  const now = new Date();
  const today = DateTime.fromJSDate(now).setZone(CLINIC_TIME_ZONE).toISODate()!;
  const isUpcoming = (visit: (typeof appointments)[number]) =>
    visit.status === "confirmed" && new Date(visit.endsAt) >= now;
  const upcoming = appointments.filter(isUpcoming).reverse();
  const past = appointments.filter((visit) => !isUpcoming(visit));

  return (
    <div className="space-y-10">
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
            <>
              <Link
                className={buttonVariants()}
                href={`/staff/clients/${id}/book?pet=${pet.id}`}
              >
                <CalendarPlus aria-hidden className="size-4" />
                {t("bookVisit")}
              </Link>
              <Link
                className={buttonVariants({ variant: "outline" })}
                href={`/staff/clients/${id}/urgent?pet=${pet.id}`}
              >
                <AlertTriangle aria-hidden className="size-4" />
                {t("urgentVisit")}
              </Link>
              <VaccinationFormDialog petId={pet.id} petName={pet.name} />
              <PetFormDialog
                pet={pet}
                staffClientId={id}
                trigger={
                  <Button variant="outline">
                    <Pencil aria-hidden className="size-4" />
                    {tAccount("edit")}
                  </Button>
                }
              />
            </>
          }
          title={pet.name}
        />
        <p className="text-muted-foreground -mt-2">
          <PetSummary now={now} pet={pet} />
        </p>
      </div>

      <section aria-labelledby="details-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="details-title">
          {tAccount("petDetailsTitle")}
        </h2>
        <dl className="grid gap-x-8 gap-y-3 border-y py-4 sm:grid-cols-[12rem_1fr]">
          <dt className="text-muted-foreground">{tAccount("sexLabel")}</dt>
          <dd>{tAccount(`sex.${pet.sex}`)}</dd>
          <dt className="text-muted-foreground">
            {tAccount("birthDateLabel")}
          </dt>
          <dd>
            {pet.birthDate
              ? format.dateTime(new Date(`${pet.birthDate}T12:00:00Z`), {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
              : "—"}
          </dd>
          <dt className="text-muted-foreground">{tAccount("notesLabel")}</dt>
          <dd className="whitespace-pre-line">{pet.notes ?? "—"}</dd>
        </dl>
      </section>

      {upcoming.length > 0 && (
        <section aria-labelledby="upcoming-title" className="space-y-3">
          <h2 className="text-xl font-semibold" id="upcoming-title">
            {tAccount("upcomingVisitsTitle")}
          </h2>
          <AppointmentList basePath="/staff/appointments" visits={upcoming} />
        </section>
      )}

      <section aria-labelledby="vaccinations-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="vaccinations-title">
          {tAccount("vaccinationsTitle")}
        </h2>
        <VaccinationTable today={today} vaccinations={vaccinations} />
      </section>

      <section aria-labelledby="past-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="past-title">
          {tAccount("pastVisitsTitle")}
        </h2>
        {past.length > 0 ? (
          <>
            <AppointmentList
              basePath="/staff/appointments"
              visits={past.slice(0, RECENT_PAST)}
            />
            {past.length > RECENT_PAST && (
              <details className="group">
                <summary className="text-primary focus-visible:ring-ring cursor-pointer rounded-sm py-2 font-medium outline-none group-open:hidden focus-visible:ring-2">
                  {tAccount("showOlder", { count: past.length - RECENT_PAST })}
                </summary>
                <AppointmentList
                  basePath="/staff/appointments"
                  visits={past.slice(RECENT_PAST)}
                />
              </details>
            )}
          </>
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {tAccount("visitsEmpty")}
          </p>
        )}
      </section>
    </div>
  );
}
