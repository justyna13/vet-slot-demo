import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Plus,
} from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";

import { AppointmentList } from "@/components/account/appointment-list";
import { PetFormDialog } from "@/components/account/pet-form-dialog";
import { PetList } from "@/components/account/pet-list";
import { PageHeader } from "@/components/layout/page-header";
import { clientDisplayName } from "@/components/staff/client-list";
import { NotActivatedBadge } from "@/components/staff/not-activated-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireStaffActor } from "@/lib/page-auth";
import { getClientCard } from "@/server/clients";
import { ApiError } from "@/server/http/errors";

type ClientCardPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function loadClient(
  id: string,
  actor: Parameters<typeof getClientCard>[1],
) {
  try {
    return await getClientCard(id, actor);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

/** Past visits shown before "show older". */
const RECENT_PAST = 10;

/** Client card for reception: contact details, pets and visits (audited). */
export default async function ClientCardPage({
  params,
  searchParams,
}: ClientCardPageProps) {
  const { id } = await params;
  // Set by the intake form: show what to do next with the new account.
  const justCreated = (await searchParams).new === "1";
  const { actor } = await requireStaffActor(`/staff/clients/${id}`);
  const [client, t, tAccount, format] = await Promise.all([
    loadClient(id, actor),
    getTranslations("staffClients"),
    getTranslations("account"),
    getFormatter(),
  ]);
  const now = new Date();
  // Visits come newest first; upcoming ones are shown nearest first.
  const isUpcoming = (visit: (typeof client.appointments)[number]) =>
    visit.status === "confirmed" && new Date(visit.endsAt) >= now;
  const upcoming = client.appointments.filter(isUpcoming).reverse();
  const past = client.appointments.filter((visit) => !isUpcoming(visit));
  const name = clientDisplayName(client);

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <Link
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2"
          href="/staff/clients"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t("backToSearch")}
        </Link>
        <PageHeader
          actions={
            <>
              {client.pets.length > 0 && (
                <>
                  <Link
                    className={buttonVariants()}
                    href={`/staff/clients/${client.id}/book`}
                  >
                    <CalendarPlus aria-hidden className="size-4" />
                    {t("bookVisit")}
                  </Link>
                  <Link
                    className={buttonVariants({ variant: "outline" })}
                    href={`/staff/clients/${client.id}/urgent`}
                  >
                    <AlertTriangle aria-hidden className="size-4" />
                    {t("urgentVisit")}
                  </Link>
                </>
              )}
              <PetFormDialog
                staffClientId={client.id}
                trigger={
                  <Button
                    variant={client.pets.length > 0 ? "outline" : "default"}
                  >
                    <Plus aria-hidden className="size-4" />
                    {tAccount("addPet")}
                  </Button>
                }
              />
            </>
          }
          title={name}
        />
        {!client.activated && (
          <p className="text-muted-foreground -mt-2 flex flex-wrap items-center gap-2 text-sm">
            <NotActivatedBadge />
            {t("notActivatedText")}
          </p>
        )}
      </div>

      {justCreated && (
        <section
          aria-labelledby="next-steps-title"
          className="border-primary/40 bg-primary/5 space-y-3 rounded-xl border p-4"
        >
          <h2 className="font-semibold" id="next-steps-title">
            {t("nextStepsTitle")}
          </h2>
          <ol className="space-y-2">
            {(
              [
                ["nextStepPet", client.pets.length > 0],
                ["nextStepBook", upcoming.length > 0],
              ] as const
            ).map(([key, done], index) => (
              <li className="flex items-center gap-2" key={key}>
                {done ? (
                  <CheckCircle2
                    aria-hidden
                    className="text-primary size-5 shrink-0"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="flex size-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold"
                  >
                    {index + 1}
                  </span>
                )}
                <span className={done ? "text-muted-foreground" : undefined}>
                  {t(key)}
                  {done && <span className="sr-only"> ({t("stepDone")})</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section aria-labelledby="contact-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="contact-title">
          {t("contactTitle")}
        </h2>
        <dl className="grid gap-x-8 gap-y-3 border-y py-4 sm:grid-cols-[14rem_1fr]">
          <dt className="text-muted-foreground">{t("email")}</dt>
          <dd className="break-all">
            <a
              className="text-primary focus-visible:ring-ring rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2"
              href={`mailto:${client.email}`}
            >
              {client.email}
            </a>
            {!client.emailVerified && (
              <span className="text-muted-foreground ml-2 text-sm">
                ({t("emailUnverified")})
              </span>
            )}
          </dd>
          <dt className="text-muted-foreground">{t("phone")}</dt>
          <dd>
            {client.phone ? (
              <a
                className="text-primary focus-visible:ring-ring rounded-sm tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-2"
                href={`tel:${client.phone}`}
              >
                {client.phone}
              </a>
            ) : (
              "—"
            )}
          </dd>
          <dt className="text-muted-foreground">{t("privacyAccepted")}</dt>
          <dd>
            {client.privacyAcceptedAt
              ? format.dateTime(new Date(client.privacyAcceptedAt), {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
              : "—"}
          </dd>
          <dt className="text-muted-foreground">{t("marketing")}</dt>
          <dd>{client.marketingConsent ? t("yes") : t("no")}</dd>
          <dt className="text-muted-foreground">{t("createdBy")}</dt>
          <dd>
            {client.createdByStaffId ? t("createdByStaff") : t("createdBySelf")}
          </dd>
        </dl>
      </section>

      <section aria-labelledby="pets-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="pets-title">
          {t("petsTitle")}
        </h2>
        {client.pets.length > 0 ? (
          <PetList
            basePath={`/staff/clients/${client.id}/pets`}
            now={now}
            pets={client.pets}
          />
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {t("petsEmpty")}
          </p>
        )}
      </section>

      <section aria-labelledby="upcoming-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="upcoming-title">
          {t("upcomingTitle")}
        </h2>
        {upcoming.length > 0 ? (
          <AppointmentList basePath="/staff/appointments" visits={upcoming} />
        ) : (
          <p className="text-muted-foreground border-y py-4">
            {t("upcomingEmpty")}
          </p>
        )}
      </section>

      <section aria-labelledby="past-title" className="space-y-3">
        <h2 className="text-xl font-semibold" id="past-title">
          {t("pastTitle")}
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
            {t("pastEmpty")}
          </p>
        )}
      </section>
    </div>
  );
}
