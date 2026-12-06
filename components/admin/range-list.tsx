import { getFormatter, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import { isWholeDays, lastDayOf } from "@/lib/admin-schedule";
import type { AdminRange } from "@/lib/schemas/admin";

import { AdminTable, Cell } from "./admin-table";
import { DeleteButton } from "./delete-button";
import { RangeDialog } from "./range-dialog";

type RangeListProps = {
  kind: "timeOff" | "roomBlock";
  entries: AdminRange[];
  resources: { id: string; name: string }[];
  /** Page path, for the "show past entries" toggle. */
  pathname: "/admin/schedule/time-off" | "/admin/schedule/room-blocks";
  showPast: boolean;
};

/** Time off or room blocks as a table with add, edit and delete. */
export async function RangeList({
  kind,
  entries,
  resources,
  pathname,
  showPast,
}: RangeListProps) {
  const [t, tSchedule, tAdmin, format] = await Promise.all([
    getTranslations(`admin.${kind}`),
    getTranslations("admin.schedule"),
    getTranslations("admin"),
    getFormatter(),
  ]);
  const names = new Map(resources.map((r) => [r.id, r.name]));
  const when = (entry: AdminRange) =>
    isWholeDays(entry.startsAt, entry.endsAt)
      ? format.dateTimeRange(
          new Date(entry.startsAt),
          lastDayOf(entry.endsAt),
          { dateStyle: "medium" },
        )
      : format.dateTimeRange(new Date(entry.startsAt), new Date(entry.endsAt), {
          dateStyle: "medium",
          timeStyle: "short",
        });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          className="text-primary text-sm underline-offset-4 hover:underline"
          href={showPast ? pathname : { pathname, query: { past: 1 } }}
        >
          {showPast ? tSchedule("hidePast") : tSchedule("showPast")}
        </Link>
        <RangeDialog kind={kind} resources={resources} />
      </div>
      {entries.length === 0 ? (
        <p className="text-muted-foreground">
          {showPast ? t("emptyAll") : t("empty")}
        </p>
      ) : (
        <AdminTable
          caption={t("title")}
          columns={[
            { label: t("resource") },
            { label: tSchedule("when") },
            { label: tSchedule("reason") },
            { label: tAdmin("common.actions"), className: "sr-only" },
          ]}
        >
          {entries.map((entry) => {
            const name = names.get(entry.resourceId) ?? "—";
            const label = `${name}, ${when(entry)}`;
            return (
              <tr key={entry.id}>
                <Cell className="font-medium">{name}</Cell>
                <Cell className="whitespace-nowrap">{when(entry)}</Cell>
                <Cell>{entry.reason}</Cell>
                <Cell className="text-right whitespace-nowrap">
                  <RangeDialog
                    entry={entry}
                    entryLabel={label}
                    kind={kind}
                    resources={resources}
                  />
                  <DeleteButton
                    description={t("deleteText")}
                    name={label}
                    path={`${kind === "timeOff" ? "/admin/time-off" : "/admin/room-blocks"}/${entry.id}`}
                  />
                </Cell>
              </tr>
            );
          })}
        </AdminTable>
      )}
    </div>
  );
}
