import { useFormatter, useTranslations } from "next-intl";

type VaccinationTableProps = {
  vaccinations: {
    id: string;
    vaccineName: string;
    administeredOn: string;
    nextDueOn: string | null;
  }[];
  /** Clinic-local `YYYY-MM-DD`; earlier due dates are marked overdue. */
  today: string;
};

/** Calendar dates (`YYYY-MM-DD`) are formatted as dates, not instants. */
const dateOnly = (value: string) => new Date(`${value}T12:00:00Z`);
const fullDate = { day: "numeric", month: "long", year: "numeric" } as const;

/** A pet's vaccinations, newest first, with overdue due dates marked. */
export function VaccinationTable({
  vaccinations,
  today,
}: VaccinationTableProps) {
  const t = useTranslations("account");
  const format = useFormatter();

  if (vaccinations.length === 0) {
    return (
      <p className="text-muted-foreground border-y py-4">
        {t("vaccinationsEmpty")}
      </p>
    );
  }

  return (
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
                        overdue ? "text-destructive font-semibold" : undefined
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
  );
}
