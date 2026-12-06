import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("privacy");
  return { title: t("title") };
}

const sections = [
  ["controllerTitle", "controllerText"],
  ["dataTitle", "dataItems"],
  ["purposeTitle", "purposeText"],
  ["basisTitle", "basisText"],
  ["accessTitle", "accessText"],
  ["rightsTitle", "rightsItems"],
  ["cookiesTitle", "cookiesText"],
  ["retentionTitle", "retentionText"],
] as const;

const listItem = (chunks: ReactNode) => <li>{chunks}</li>;

export default async function PrivacyPage() {
  const t = await getTranslations("privacy");

  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <header className="mb-10 space-y-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          {t("title")}
        </h1>
        <p className="text-muted-foreground">{t("updated")}</p>
      </header>
      <div className="space-y-9">
        {sections.map(([title, body]) => (
          <section className="space-y-3" key={title}>
            <h2 className="text-xl font-semibold">{t(title)}</h2>
            {body.endsWith("Items") ? (
              <ul className="list-disc space-y-2 pl-5 leading-7">
                {t.rich(body, { li: listItem })}
              </ul>
            ) : (
              <p className="leading-7">{t(body)}</p>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
