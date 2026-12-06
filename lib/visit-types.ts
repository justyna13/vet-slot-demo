type Translator = {
  (key: string): string;
  has: (key: string) => boolean;
};

/**
 * Display texts of a visit type from `visitTypes.<code>.*` (names are not
 * stored in the database, so more languages can be added). An admin can add
 * a type whose code has no messages yet; it then shows a readable code.
 */
export function visitTypeText(tVisitTypes: Translator, code: string) {
  const name = tVisitTypes.has(`${code}.name`)
    ? tVisitTypes(`${code}.name`)
    : code.replaceAll("_", " ");
  const description = tVisitTypes.has(`${code}.description`)
    ? tVisitTypes(`${code}.description`)
    : undefined;
  return { name, description };
}

/** Whole złoty without decimals, e.g. "150 zł"; otherwise "152,50 zł". */
export function priceFormat(priceCents: number) {
  return {
    style: "currency",
    currency: "PLN",
    maximumFractionDigits: priceCents % 100 === 0 ? 0 : 2,
  } as const;
}
