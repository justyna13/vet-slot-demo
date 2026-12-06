import { getTranslations } from "next-intl/server";

import { ActiveBadge } from "@/components/admin/active-badge";
import { AdminTable, Cell } from "@/components/admin/admin-table";
import { DeleteButton } from "@/components/admin/delete-button";
import { DoctorFormDialog } from "@/components/admin/doctor-form-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { specializationLabel } from "@/lib/catalog-labels";
import { requireAdminActor } from "@/lib/page-auth";
import { listDoctors, listSpecializations } from "@/server/admin/catalog";

/** Doctors with their specializations; add, edit, deactivate, delete. */
export default async function AdminDoctorsPage() {
  await requireAdminActor("/admin/doctors");
  const [t, tAdmin, doctors, specializations] = await Promise.all([
    getTranslations("admin.doctors"),
    getTranslations("admin"),
    listDoctors(),
    listSpecializations(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<DoctorFormDialog specializations={specializations} />}
        description={t("intro")}
        title={t("title")}
      />
      {doctors.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <AdminTable
          caption={t("title")}
          columns={[
            { label: t("name") },
            { label: t("specializations") },
            { label: tAdmin("common.status") },
            { label: tAdmin("common.actions"), className: "sr-only" },
          ]}
        >
          {doctors.map((doctor) => (
            <tr key={doctor.id}>
              <Cell className="font-medium">{doctor.displayName}</Cell>
              <Cell>
                <div className="flex flex-wrap gap-1">
                  {doctor.specializations.length === 0 ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    doctor.specializations.map((specialization) => (
                      <Badge key={specialization.id} variant="outline">
                        {specializationLabel(tAdmin, specialization.code)}
                      </Badge>
                    ))
                  )}
                </div>
              </Cell>
              <Cell>
                <ActiveBadge active={doctor.active} />
              </Cell>
              <Cell className="text-right whitespace-nowrap">
                <DoctorFormDialog
                  doctor={doctor}
                  specializations={specializations}
                />
                <DeleteButton
                  description={t("deleteText")}
                  inUseMessage={t("inUse")}
                  name={doctor.displayName}
                  path={`/admin/doctors/${doctor.id}`}
                />
              </Cell>
            </tr>
          ))}
        </AdminTable>
      )}
    </div>
  );
}
