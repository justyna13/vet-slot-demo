import { DateTime } from "luxon";
import { Search, X } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { z } from "zod";

import { AdminTable, Cell } from "@/components/admin/admin-table";
import { AuditMetadata } from "@/components/admin/audit-metadata";
import { Pagination } from "@/components/admin/pagination";
import { selectClassName } from "@/components/forms/field";
import { PageHeader } from "@/components/layout/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { CLINIC_TIME_ZONE } from "@/lib/clinic";
import { requireAdminActor } from "@/lib/page-auth";
import { listAuditLog } from "@/server/admin/audit-log";

type AuditLogPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const PAGE_SIZE = 50;

/** Action prefixes offered as filter groups (`<prefix>.*`). */
const ACTION_GROUPS = [
  "appointment",
  "client",
  "pet",
  "vaccination",
  "user",
  "auth",
  "doctor",
  "room",
  "visit_type",
  "specialization",
  "working_hours",
  "time_off",
  "room_block",
  "settings",
  "demo",
] as const;

const id = z.string().trim().min(1).max(64);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const querySchema = z.object({
  group: z.enum(ACTION_GROUPS).optional().catch(undefined),
  from: date.optional().catch(undefined),
  to: date.optional().catch(undefined),
  actor: id.optional().catch(undefined),
  entity: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional()
    .catch(undefined),
  entityId: id.optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
});

type Query = z.output<typeof querySchema>;

/** Start of a clinic-local day as an ISO instant. */
const dayStart = (value: string, plusDays = 0) =>
  DateTime.fromISO(value, { zone: CLINIC_TIME_ZONE })
    .plus({ days: plusDays })
    .toUTC()
    .toISO()!;

/** Staff pages that show the audited record, where one exists. */
function recordHref(entity: string, entityId: string) {
  if (entity === "appointments") return `/staff/appointments/${entityId}`;
  if (entity === "client_profiles") return `/staff/clients/${entityId}`;
  return null;
}

/**
 * Audit log viewer, newest first: who did what and when. Filters are a GET
 * form, so every view has its own URL; clicking a person or a record
 * narrows the list to them.
 */
export default async function AuditLogPage({
  searchParams,
}: AuditLogPageProps) {
  const raw = await searchParams;
  const one = (key: string) =>
    typeof raw[key] === "string" && raw[key] !== "" ? raw[key] : undefined;
  const query = querySchema.parse({
    group: one("group"),
    from: one("from"),
    to: one("to"),
    actor: one("actor"),
    entity: one("entity"),
    entityId: one("entityId"),
    page: raw.page,
  });
  await requireAdminActor("/admin/audit-log");
  const [t, format, result] = await Promise.all([
    getTranslations("admin.audit"),
    getFormatter(),
    listAuditLog({
      action: query.group ? `${query.group}.` : undefined,
      from: query.from ? dayStart(query.from) : undefined,
      to: query.to ? dayStart(query.to, 1) : undefined,
      actorId: query.actor,
      entity: query.entityId ? query.entity : undefined,
      entityId: query.entityId,
      page: query.page,
      pageSize: PAGE_SIZE,
    }),
  ]);
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  const params = (overrides: Partial<Query>) => {
    const next = { ...query, page: 1, ...overrides };
    return Object.fromEntries(
      Object.entries(next).filter(
        ([key, value]) =>
          value !== undefined && !(key === "page" && value === 1),
      ),
    ) as Record<string, string | number>;
  };
  const href = (overrides: Partial<Query>) => ({
    pathname: "/admin/audit-log",
    query: params(overrides),
  });
  const actionLabel = (action: string) => {
    const key = `actions.${action.replace(".", "_")}`;
    return t.has(key) ? t(key) : action;
  };
  const entityLabel = (entity: string) =>
    t.has(`entities.${entity}`) ? t(`entities.${entity}`) : entity;
  const actorFilterEmail =
    query.actor &&
    result.items.find((item) => item.actorId === query.actor)?.actorEmail;

  return (
    <div className="space-y-6">
      <PageHeader description={t("intro")} title={t("title")} />

      <form action="" className="flex flex-wrap items-end gap-3" role="search">
        {query.actor && (
          <input name="actor" type="hidden" value={query.actor} />
        )}
        {query.entityId && (
          <>
            <input name="entity" type="hidden" value={query.entity} />
            <input name="entityId" type="hidden" value={query.entityId} />
          </>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="audit-group">{t("group")}</Label>
          <select
            className={selectClassName}
            defaultValue={query.group ?? ""}
            id="audit-group"
            name="group"
          >
            <option value="">{t("allGroups")}</option>
            {ACTION_GROUPS.map((group) => (
              <option key={group} value={group}>
                {t(`groups.${group}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-from">{t("from")}</Label>
          <Input
            defaultValue={query.from}
            id="audit-from"
            name="from"
            type="date"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-to">{t("to")}</Label>
          <Input defaultValue={query.to} id="audit-to" name="to" type="date" />
        </div>
        <Button type="submit">
          <Search aria-hidden className="size-4" />
          {t("filter")}
        </Button>
        <Link
          className={buttonVariants({ variant: "ghost" })}
          href="/admin/audit-log"
        >
          {t("clear")}
        </Link>
      </form>

      {(query.actor || query.entityId) && (
        <div className="flex flex-wrap gap-2">
          {query.actor && (
            <Link
              aria-label={t("removeFilter", {
                filter: actorFilterEmail ?? t("thisPerson"),
              })}
              className="bg-muted hover:bg-accent inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm"
              href={href({ actor: undefined })}
            >
              {t("actorFilter", { actor: actorFilterEmail ?? t("thisPerson") })}
              <X aria-hidden className="size-3.5" />
            </Link>
          )}
          {query.entityId && query.entity && (
            <Link
              aria-label={t("removeFilter", {
                filter: entityLabel(query.entity),
              })}
              className="bg-muted hover:bg-accent inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm"
              href={href({ entity: undefined, entityId: undefined })}
            >
              {t("entityFilter", { entity: entityLabel(query.entity) })}
              <X aria-hidden className="size-3.5" />
            </Link>
          )}
        </div>
      )}

      <p aria-live="polite" className="text-muted-foreground text-sm">
        {t("count", { count: result.total })}
      </p>

      {result.items.length > 0 && (
        <AdminTable
          caption={t("title")}
          columns={[
            { label: t("when") },
            { label: t("actor") },
            { label: t("action") },
            { label: t("record") },
            { label: t("ip") },
          ]}
        >
          {result.items.map((item) => {
            const record = item.entityId
              ? recordHref(item.entity, item.entityId)
              : null;
            return (
              <tr className="align-top" key={item.id}>
                <Cell className="whitespace-nowrap tabular-nums">
                  {format.dateTime(new Date(item.createdAt), {
                    dateStyle: "short",
                    timeStyle: "medium",
                  })}
                </Cell>
                <Cell className="max-w-56 break-all">
                  {item.actorId ? (
                    <Link
                      className="underline-offset-4 hover:underline"
                      href={href({ actor: item.actorId })}
                      title={t("filterByActor")}
                    >
                      {item.actorEmail ?? t("deletedUser")}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">{t("system")}</span>
                  )}
                </Cell>
                <Cell>
                  <span className="font-medium">
                    {actionLabel(item.action)}
                  </span>
                  <AuditMetadata metadata={item.metadata} />
                </Cell>
                <Cell>
                  <span className="block">{entityLabel(item.entity)}</span>
                  {item.entityId && (
                    <span className="flex flex-wrap gap-x-3 text-xs">
                      <Link
                        className="text-primary underline-offset-4 hover:underline"
                        href={href({
                          entity: item.entity,
                          entityId: item.entityId,
                        })}
                      >
                        {t("history")}
                      </Link>
                      {record && (
                        <Link
                          className="text-primary underline-offset-4 hover:underline"
                          href={record}
                        >
                          {t("open")}
                        </Link>
                      )}
                    </span>
                  )}
                </Cell>
                <Cell className="text-muted-foreground font-mono text-xs whitespace-nowrap">
                  {item.ip ?? "—"}
                </Cell>
              </tr>
            );
          })}
        </AdminTable>
      )}

      <Pagination
        hrefFor={(target) => href({ page: target })}
        page={query.page}
        pages={pages}
      />
    </div>
  );
}
