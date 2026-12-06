import { ArrowLeft, Pencil } from "lucide-react";
import { DateTime } from "luxon";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { AppointmentRow } from "@/components/account/appointment-row";
import { DeletePetButton } from "@/components/account/delete-pet-button";
import { PetFormDialog } from "@/components/account/pet-form-dialog";
import { PetSummary } from "@/components/account/pet-summary";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireClientActor } from "@/lib/page-auth";
import { clientPetHistorySchema } from "@/server/api/schemas";
import { ApiError } from "@/server/http/errors";
import { getPetHistory } from "@/server/pets";

type PetPageProps = { params: Promise<{ id: string }> };

async function loadHistory(
  id: string,
  actor: Parameters<typeof getPetHistory>[1],
) {
  try {
    // The schema drops staff-only fields (staff notes) before rendering.
    return clientPetHistorySchema.parse(await getPetHistory(id, actor));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

/** Past visits shown before "show older". */
const RECENT_PAST = 10;

type Visit = Parameters<typeof AppointmentRow>[0]["appointment"] & {
  id: string;
};

function VisitList({ visits }: { visits: Visit[] }) {
  return (
    <ul className="divide-y border-y">
      {visits.map((visit) => (
        <li key={visit.id}>
          <AppointmentRow appointment={visit} />
        </li>
      ))}
    </ul>
  );
}

/** Calendar dates (`YYYY-MM-DD`) are formatted as dates, not instants. */
function dateOnly(value: string) {
  return new Date(`${value}T12:00:00Z`);
}

export default async function PetPage({ params }: PetPageProps) {
  const { id } = await params;
  const { actor } = await requireClientActor(`/account/pets/${id}`);
  const [{ pet, appointments, vaccinations }, t, format] = await Promise.all([
    loadHistory(id, actor),
    getTranslations("account"),
    getFormatter(),
  ]);
  const now = new Date();
  const today = DateTime.fromJSDate(now).setZone("Europe/Warsaw").toISODate()!;
  const fullDate = { day: "numeric", month: "long", year: "numeric" } as const;
  // History comes newest first; upcoming visits are shown nearest first.
  const isUpcoming = (visit: (typeof appointments)[number]) =>
    visit.status === "confirmed" && new Date(visit.startsAt) >= now;
  const upcoming = appointments.filter(isUpcoming).reverse();
  // Everything else, including cancelled visits that were planned ahead.
  const past = appointments.filter((visit) => !isUpcoming(visit));

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <Link
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2"
          href="/account/pets"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t("backToPets")}
        </Link>
        <PageHeader
          actions={
            <>
              <PetFormDialog
                pet={pet}
                trigger={
                  <Button variant="outline">
                    <Pencil aria-hidden className="size-4" />
                    {t("edit")}
                  </Button>
                }
              />
              <DeletePetButton pet={pet} />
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
          {t("petDetailsTitle")}
        </h2>
        <dl className="grid gap-x-8 gap-y-3 border-y py-4 sm:grid-cols-[12rem_1fr]">
          <dt className="text-muted-foreground">{t("sexLabel")}</dt>
          <dd>{t(`sex.${pet.sex}`)}</dd>
          <dt className="text-muted-foreground">{t("birthDateLabel")}</dt>
          <dd>
            {pet.birthDate
              ? format.dateTime(dateOnly(pet.birthDate), fullDate)
              : "—"}
          </dd>
          <dt className="text-muted-foreground">{t("notesLabel")}</dt>
          <dd className="whitespace-pre-line">{pet.notes ?? "—"}</dd>
        </dl>
      </section>

      {upcoming.length > 0 && (
        <section aria-labelledby="upcoming-title" className="space-y-3">
          <h2 className="text-xl font-semibold" id="upcoming-title">
            {t("upcomingVisitsTitle")}
          </h2>
          <VisitList visits={upcoming} />
        </section>
      )}

      <section aria-labelledby="vaccinations-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="vaccinations-title">
          {t("vaccinationsTitle")}
        </h2>
        {vaccinations.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-muted-foreground border-b text-sm">
                <tr>
                  <th className="py-2 pr-4 font-medium" scope="col">
                    {t("vaccine")}
                  </th>
                  <th className="py-2 pr-4 font-medium" scope="col">
                    {t("administeredOn")}
                  </th>
                  <th className="py-2 font-medium" scope="col">
                    {t("nextDueOn")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {vaccinations.map((vaccination) => {
                  const overdue =
                    !!vaccination.nextDueOn && vaccination.nextDueOn < today;
                  return (
                    <tr key={vaccination.id}>
                      <th className="py-3 pr-4 font-semibold" scope="row">
                        {vaccination.vaccineName}
                      </th>
                      <td className="py-3 pr-4 tabular-nums">
                        {format.dateTime(
                          dateOnly(vaccination.administeredOn),
                          fullDate,
                        )}
                      </td>
                      <td className="py-3 tabular-nums">
                        {vaccination.nextDueOn ? (
                          <span
                            className={
                              overdue
                                ? "text-destructive font-semibold"
                                : undefined
                            }
                          >
                            {format.dateTime(
                              dateOnly(vaccination.nextDueOn),
                              fullDate,
                            )}
                            {overdue && ` (${t("overdue")})`}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {t("vaccinationsEmpty")}
          </p>
        )}
      </section>

      <section aria-labelledby="past-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="past-title">
          {t("pastVisitsTitle")}
        </h2>
        {past.length > 0 ? (
          <>
            <VisitList visits={past.slice(0, RECENT_PAST)} />
            {past.length > RECENT_PAST && (
              <details className="group">
                <summary className="text-primary focus-visible:ring-ring cursor-pointer rounded-sm py-2 font-medium outline-none group-open:hidden focus-visible:ring-2">
                  {t("showOlder", { count: past.length - RECENT_PAST })}
                </summary>
                <VisitList visits={past.slice(RECENT_PAST)} />
              </details>
            )}
          </>
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {t("visitsEmpty")}
          </p>
        )}
      </section>
    </div>
  );
}
