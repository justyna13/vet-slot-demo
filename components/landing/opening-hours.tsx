import { DateTime } from "luxon";
import { getLocale, getTranslations } from "next-intl/server";

type OpeningHoursProps = {
  timezone: string;
  hours: { weekday: number; opensAt: string; closesAt: string }[];
};

/** The week from Monday, today's row marked; days without hours are closed. */
export async function OpeningHours({ timezone, hours }: OpeningHoursProps) {
  const [t, locale] = await Promise.all([
    getTranslations("landing"),
    getLocale(),
  ]);
  const today = DateTime.now().setZone(timezone).weekday;
  const byWeekday = new Map(hours.map((row) => [row.weekday, row]));

  return (
    <section
      aria-labelledby="hours-title"
      className="bg-card rounded-xl border p-5 sm:p-6"
    >
      <h2 className="text-lg font-semibold" id="hours-title">
        {t("hoursTitle")}
      </h2>
      <dl className="mt-4 space-y-0.5">
        {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
          const row = byWeekday.get(weekday);
          const isToday = weekday === today;
          // 2024-01-01 was a Monday.
          const name = DateTime.local(2024, 1, weekday)
            .setLocale(locale)
            .toFormat("cccc");
          return (
            <div
              aria-current={isToday ? "date" : undefined}
              className={
                isToday
                  ? "bg-accent text-accent-foreground -mx-3 flex justify-between rounded-md px-3 py-1.5 font-semibold"
                  : "flex justify-between py-1.5"
              }
              key={weekday}
            >
              <dt className="first-letter:uppercase">
                {name}
                {isToday && (
                  <span className="text-muted-foreground font-normal">
                    {" "}
                    ({t("today")})
                  </span>
                )}
              </dt>
              <dd
                className={
                  row ? "tabular-nums" : "text-muted-foreground font-normal"
                }
              >
                {row
                  ? t("hoursRange", {
                      opens: row.opensAt,
                      closes: row.closesAt,
                    })
                  : t("closed")}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
