import { getFormatter, getTranslations } from "next-intl/server";

import { DataExportButton } from "@/components/account/data-export-button";
import { DeleteAccountButton } from "@/components/account/delete-account-button";
import { ProfileForm } from "@/components/account/profile-form";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { requireClientActor } from "@/lib/page-auth";
import { getOwnProfile } from "@/server/clients";

export default async function ProfilePage() {
  const { actor } = await requireClientActor("/account/profile");
  const [t, format, profile] = await Promise.all([
    getTranslations("account"),
    getFormatter(),
    getOwnProfile(actor),
  ]);

  return (
    <div className="space-y-10">
      <PageHeader description={t("profileIntro")} title={t("profileTitle")} />

      <section aria-labelledby="contact-title" className="max-w-2xl space-y-5">
        <h2 className="text-xl font-semibold" id="contact-title">
          {t("contactTitle")}
        </h2>
        <div className="space-y-1">
          <p className="text-sm font-medium">{t("emailLabel")}</p>
          <p className="flex flex-wrap items-center gap-2">
            {profile.email}
            <Badge variant={profile.emailVerified ? "secondary" : "outline"}>
              {profile.emailVerified
                ? t("emailVerified")
                : t("emailNotVerified")}
            </Badge>
          </p>
        </div>
        <ProfileForm
          profile={{
            firstName: profile.firstName,
            lastName: profile.lastName,
            phone: profile.phone,
            marketingConsent: profile.marketingConsent,
          }}
        />
        {profile.privacyAcceptedAt && (
          <p className="text-muted-foreground text-sm">
            {t("privacyAccepted", {
              date: format.dateTime(new Date(profile.privacyAcceptedAt), {
                day: "numeric",
                month: "long",
                year: "numeric",
              }),
            })}
          </p>
        )}
      </section>

      <section
        aria-labelledby="data-title"
        className="max-w-2xl space-y-3 border-t pt-8"
      >
        <h2 className="text-xl font-semibold" id="data-title">
          {t("dataTitle")}
        </h2>
        <p className="text-muted-foreground">{t("exportText")}</p>
        <DataExportButton />
      </section>

      <section
        aria-labelledby="delete-title"
        className="max-w-2xl space-y-3 border-t pt-8"
      >
        <h2 className="text-xl font-semibold" id="delete-title">
          {t("deleteTitle")}
        </h2>
        <p className="text-muted-foreground">{t("deleteText")}</p>
        <DeleteAccountButton />
      </section>
    </div>
  );
}
