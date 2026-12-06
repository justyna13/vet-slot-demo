import { getTranslations } from "next-intl/server";

import { RangeList } from "@/components/admin/range-list";
import { PageHeader } from "@/components/layout/page-header";
import { requireAdminActor } from "@/lib/page-auth";
import { listRooms } from "@/server/admin/catalog";
import { listRoomBlocks } from "@/server/admin/schedule";

type RoomBlocksPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Room blocks (e.g. repairs): current and upcoming, or all with `?past=1`. */
export default async function AdminRoomBlocksPage({
  searchParams,
}: RoomBlocksPageProps) {
  const showPast = (await searchParams).past === "1";
  await requireAdminActor("/admin/schedule/room-blocks");
  const [t, rooms, entries] = await Promise.all([
    getTranslations("admin.roomBlock"),
    listRooms(),
    listRoomBlocks(showPast ? {} : { from: new Date().toISOString() }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader description={t("intro")} title={t("title")} />
      <RangeList
        entries={entries.map(({ roomId, ...entry }) => ({
          ...entry,
          resourceId: roomId,
        }))}
        kind="roomBlock"
        pathname="/admin/schedule/room-blocks"
        resources={rooms.map((r) => ({ id: r.id, name: r.name }))}
        showPast={showPast}
      />
    </div>
  );
}
