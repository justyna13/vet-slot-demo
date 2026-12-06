import { getFormatter, getTranslations } from "next-intl/server";

import { priceFormat, visitTypeText } from "@/lib/visit-types";

type PriceListProps = {
  visitTypes: {
    id: string;
    code: string;
    durationMin: number;
    priceCents: number;
  }[];
};

/**
 * The clinic's price board: service, dotted leader, price. Leaders are
 * decoration only; screen readers hear name, price, duration and details.
 */
export async function PriceList({ visitTypes }: PriceListProps) {
  const [t, tVisitTypes, format] = await Promise.all([
    getTranslations("landing"),
    getTranslations("visitTypes"),
    getFormatter(),
  ]);

  if (visitTypes.length === 0) {
    return <p className="text-muted-foreground">{t("servicesEmpty")}</p>;
  }

  return (
    <ul className="grid gap-x-14 gap-y-6 md:grid-cols-2">
      {[...visitTypes]
        .sort((a, b) => a.priceCents - b.priceCents)
        .map((visitType) => {
          const { name, description } = visitTypeText(
            tVisitTypes,
            visitType.code,
          );
          return (
            <li key={visitType.id}>
              <div className="flex items-baseline gap-3">
                <span className="font-semibold">{name}</span>
                <span
                  aria-hidden
                  className="border-foreground/25 min-w-6 flex-1 border-b-2 border-dotted"
                />
                <span className="text-lg font-semibold tabular-nums">
                  {format.number(
                    visitType.priceCents / 100,
                    priceFormat(visitType.priceCents),
                  )}
                </span>
              </div>
              <p className="text-muted-foreground mt-1 text-sm">
                <span className="tabular-nums">
                  {t("duration", { minutes: visitType.durationMin })}
                </span>
                {description && <>. {description}</>}
              </p>
            </li>
          );
        })}
    </ul>
  );
}
