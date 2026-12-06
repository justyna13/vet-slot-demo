import { getTranslations } from "next-intl/server";

export default async function HomePage() {
  const t = await getTranslations("landing");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-20">
      <section className="max-w-3xl space-y-6">
        <p className="text-primary text-sm font-semibold tracking-[0.16em] uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="text-4xl leading-tight font-semibold tracking-tight sm:text-6xl">
          {t("title")}
        </h1>
        <p className="text-muted-foreground max-w-2xl text-lg leading-8">
          {t("description")}
        </p>
      </section>
    </div>
  );
}
