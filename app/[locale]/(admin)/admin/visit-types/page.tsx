import { getFormatter, getTranslations } from "next-intl/server";

import { ActiveBadge } from "@/components/admin/active-badge";
import { AdminTable, Cell } from "@/components/admin/admin-table";
import { DeleteButton } from "@/components/admin/delete-button";
import { VisitTypeFormDialog } from "@/components/admin/visit-type-form-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { specializationLabel } from "@/lib/catalog-labels";
import { requireAdminActor } from "@/lib/page-auth";
import { priceFormat, visitTypeText } from "@/lib/visit-types";
import { listSpecializations, listVisitTypes } from "@/server/admin/catalog";

/** Visit types with duration, room, specialization and price. */
export default async function AdminVisitTypesPage() {
  await requireAdminActor("/admin/visit-types");
  const [t, tAdmin, tVisitTypes, format, visitTypes, specializations] =
    await Promise.all([
      getTranslations("admin.visitTypes"),
      getTranslations("admin"),
      getTranslations("visitTypes"),
      getFormatter(),
      listVisitTypes(),
      listSpecializations(),
    ]);
  const specializationCode = new Map(
    specializations.map((s) => [s.id, s.code]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<VisitTypeFormDialog specializations={specializations} />}
        description={t("intro")}
        title={t("title")}
      />
      {visitTypes.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <AdminTable
          caption={t("title")}
          columns={[
            { label: t("name") },
            { label: t("time") },
            { label: t("roomType") },
            { label: t("specialization") },
            { label: t("price"), className: "text-right" },
            { label: tAdmin("common.status") },
            { label: tAdmin("common.actions"), className: "sr-only" },
          ]}
        >
          {visitTypes.map((visitType) => {
            const name = visitTypeText(tVisitTypes, visitType.code).name;
            const code = visitType.requiredSpecializationId
              ? specializationCode.get(visitType.requiredSpecializationId)
              : undefined;
            return (
              <tr key={visitType.id}>
                <Cell>
                  <span className="block font-medium">{name}</span>
                  <span className="text-muted-foreground font-mono text-xs">
                    {visitType.code}
                  </span>
                </Cell>
                <Cell className="whitespace-nowrap">
                  {visitType.bufferMin > 0
                    ? t("durationWithBuffer", {
                        duration: visitType.durationMin,
                        buffer: visitType.bufferMin,
                      })
                    : t("durationOnly", { duration: visitType.durationMin })}
                </Cell>
                <Cell>{tAdmin(`roomTypes.${visitType.roomType}`)}</Cell>
                <Cell>
                  {code ? (
                    specializationLabel(tAdmin, code)
                  ) : (
                    <span className="text-muted-foreground">
                      {t("anyDoctor")}
                    </span>
                  )}
                </Cell>
                <Cell className="text-right whitespace-nowrap tabular-nums">
                  {format.number(
                    visitType.priceCents / 100,
                    priceFormat(visitType.priceCents),
                  )}
                </Cell>
                <Cell>
                  <ActiveBadge active={visitType.active} />
                </Cell>
                <Cell className="text-right whitespace-nowrap">
                  <VisitTypeFormDialog
                    specializations={specializations}
                    visitType={visitType}
                  />
                  <DeleteButton
                    description={t("deleteText")}
                    inUseMessage={t("inUse")}
                    name={name}
                    path={`/admin/visit-types/${visitType.id}`}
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
