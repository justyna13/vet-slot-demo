import { getTranslations } from "next-intl/server";

import { ActiveBadge } from "@/components/admin/active-badge";
import { AdminTable, Cell } from "@/components/admin/admin-table";
import { DeleteButton } from "@/components/admin/delete-button";
import { RoomFormDialog } from "@/components/admin/room-form-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { requireAdminActor } from "@/lib/page-auth";
import { listRooms } from "@/server/admin/catalog";

/** Rooms by type; add, edit, deactivate, delete. */
export default async function AdminRoomsPage() {
  await requireAdminActor("/admin/rooms");
  const [t, tAdmin, rooms] = await Promise.all([
    getTranslations("admin.rooms"),
    getTranslations("admin"),
    listRooms(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RoomFormDialog />}
        description={t("intro")}
        title={t("title")}
      />
      {rooms.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <AdminTable
          caption={t("title")}
          columns={[
            { label: t("name") },
            { label: t("type") },
            { label: tAdmin("common.status") },
            { label: tAdmin("common.actions"), className: "sr-only" },
          ]}
        >
          {rooms.map((room) => (
            <tr key={room.id}>
              <Cell className="font-medium">{room.name}</Cell>
              <Cell>{tAdmin(`roomTypes.${room.type}`)}</Cell>
              <Cell>
                <ActiveBadge active={room.active} />
              </Cell>
              <Cell className="text-right whitespace-nowrap">
                <RoomFormDialog room={room} />
                <DeleteButton
                  description={t("deleteText")}
                  inUseMessage={t("inUse")}
                  name={room.name}
                  path={`/admin/rooms/${room.id}`}
                />
              </Cell>
            </tr>
          ))}
        </AdminTable>
      )}
    </div>
  );
}
