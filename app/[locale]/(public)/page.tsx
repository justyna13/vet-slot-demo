import { getTranslations } from "next-intl/server";

import { Faq } from "@/components/landing/faq";
import { OpeningHours } from "@/components/landing/opening-hours";
import { PriceList } from "@/components/landing/price-list";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/page-auth";
import {
  getClinicInfo,
  getPublicBookingRules,
  listActiveVisitTypes,
} from "@/server/catalog";

const steps = [
  { title: "step1Title", text: "step1Text" },
  { title: "step2Title", text: "step2Text" },
  { title: "step3Title", text: "step3Text" },
] as const;

const faq = [
  ["faqAccountQ", "faqAccountA"],
  ["faqCancelQ", "faqCancelA"],
  ["faqLimitQ", "faqLimitA"],
  ["faqUrgentQ", "faqUrgentA"],
  ["faqPaymentQ", "faqPaymentA"],
] as const;

/** Public landing page; reads the catalog directly (ADR-018). */
export default async function HomePage() {
  const [t, visitTypes, clinic, rules, user] = await Promise.all([
    getTranslations("landing"),
    listActiveVisitTypes(),
    getClinicInfo(),
    getPublicBookingRules(),
    getCurrentUser(),
  ]);
  const values = {
    hours: rules.cancellationWindowH,
    max: rules.maxActiveAppointments,
    days: rules.bookingHorizonDays,
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <section className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
        <div className="max-w-2xl space-y-6">
          <h1 className="text-4xl leading-[1.1] font-bold tracking-tight text-balance sm:text-6xl">
            {t("title")}
          </h1>
          <p className="text-muted-foreground max-w-xl text-lg leading-8">
            {t("description")}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link className={buttonVariants({ size: "lg" })} href="/book">
              {t("heroCta")}
            </Link>
            <a
              className={buttonVariants({ size: "lg", variant: "outline" })}
              href="#cennik"
            >
              {t("heroSecondary")}
            </a>
          </div>
        </div>
        <OpeningHours hours={clinic.openingHours} timezone={clinic.timezone} />
      </section>

      <section
        aria-labelledby="services-title"
        className="scroll-mt-20 border-t py-14 sm:py-20"
        id="cennik"
      >
        <div className="mb-10 max-w-xl space-y-2">
          <h2 className="text-3xl font-bold tracking-tight" id="services-title">
            {t("servicesTitle")}
          </h2>
          <p className="text-muted-foreground">{t("servicesIntro")}</p>
        </div>
        <PriceList visitTypes={visitTypes} />
      </section>

      <section
        aria-labelledby="steps-title"
        className="border-t py-14 sm:py-20"
      >
        <h2
          className="mb-10 text-3xl font-bold tracking-tight"
          id="steps-title"
        >
          {t("stepsTitle")}
        </h2>
        <ol className="grid gap-8 md:grid-cols-3">
          {steps.map((step, index) => (
            <li className="flex gap-4" key={step.title}>
              <span
                aria-hidden
                className="bg-primary text-primary-foreground flex size-9 shrink-0 items-center justify-center rounded-full font-bold tabular-nums"
              >
                {index + 1}
              </span>
              <div className="space-y-1.5">
                <h3 className="font-semibold">{t(step.title)}</h3>
                <p className="text-muted-foreground">{t(step.text, values)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="faq-title"
        className="grid gap-8 border-t py-14 sm:py-20 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-16"
      >
        <h2 className="text-3xl font-bold tracking-tight" id="faq-title">
          {t("faqTitle")}
        </h2>
        <Faq
          items={faq.map(([question, answer]) => ({
            question: t(question),
            answer: t(answer, values),
          }))}
        />
      </section>

      <section
        aria-labelledby="cta-title"
        className="bg-primary text-primary-foreground mb-14 flex flex-col gap-6 rounded-2xl px-6 py-10 sm:mb-20 sm:px-10 md:flex-row md:items-center md:justify-between"
      >
        <div className="space-y-2">
          <h2 className="text-2xl font-bold tracking-tight" id="cta-title">
            {t("ctaTitle", values)}
          </h2>
          <p className="opacity-90">{t("ctaText")}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            className={buttonVariants({
              size: "lg",
              variant: "secondary",
            })}
            href="/book"
          >
            {t("heroCta")}
          </Link>
          {!user && (
            <Link
              className="focus-visible:ring-primary-foreground inline-flex h-11 items-center rounded-md px-4 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
              href="/register"
            >
              {t("ctaRegister")}
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
