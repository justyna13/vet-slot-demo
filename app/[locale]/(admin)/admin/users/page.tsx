import { Search } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { z } from "zod";

import { AdminTable, Cell } from "@/components/admin/admin-table";
import { Pagination } from "@/components/admin/pagination";
import { UserBanDialog } from "@/components/admin/user-ban-dialog";
import { UserRoleDialog } from "@/components/admin/user-role-dialog";
import { selectClassName } from "@/components/forms/field";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { requireAdminActor } from "@/lib/page-auth";
import { USER_ROLES, type AdminUser } from "@/lib/schemas/admin";
import { isDemoMode, isDemoUser } from "@/server/auth/demo";
import { listUsers } from "@/server/users/manage";

type AdminUsersPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const PAGE_SIZE = 20;

const querySchema = z.object({
  q: z.string().trim().max(100).catch(""),
  role: z.enum(USER_ROLES).optional().catch(undefined),
  status: z.enum(["banned", "active"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
});

/**
 * Users: search by name or e-mail, filter by role and ban; change roles
 * and ban accounts. An admin cannot act on their own account, nor on demo
 * accounts in demo mode (the server refuses both too).
 */
export default async function AdminUsersPage({
  searchParams,
}: AdminUsersPageProps) {
  const raw = await searchParams;
  const query = querySchema.parse({
    q: typeof raw.q === "string" ? raw.q : "",
    role: raw.role,
    status: raw.status,
    page: raw.page,
  });
  const { session, demo } = await requireAdminActor("/admin/users");
  const [t, format, result] = await Promise.all([
    getTranslations("admin.users"),
    getFormatter(),
    listUsers({
      search: query.q || undefined,
      role: query.role,
      banned:
        query.status === undefined
          ? undefined
          : query.status === "banned"
            ? "true"
            : "false",
      page: query.page,
      pageSize: PAGE_SIZE,
    }),
  ]);
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const filters = {
    ...(query.q ? { q: query.q } : {}),
    ...(query.role ? { role: query.role } : {}),
    ...(query.status ? { status: query.status } : {}),
  };
  const lockReason = (user: AdminUser) => {
    if (user.id === session.user.id) return t("lockedSelf");
    if (isDemoMode() && isDemoUser(user.id)) return t("lockedDemo");
    if (user.anonymized) return t("lockedAnonymized");
    return null;
  };

  return (
    <div className="space-y-6">
      <PageHeader description={t("intro")} title={t("title")} />
      {demo && (
        <Alert>
          <AlertDescription>{t("demoNotice")}</AlertDescription>
        </Alert>
      )}

      <form action="" className="flex flex-wrap items-end gap-3" role="search">
        <div className="min-w-56 flex-1 space-y-1.5">
          <Label htmlFor="user-search">{t("searchLabel")}</Label>
          <Input
            autoComplete="off"
            defaultValue={query.q}
            id="user-search"
            name="q"
            placeholder={t("searchPlaceholder")}
            type="search"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="user-role">{t("role")}</Label>
          <select
            className={selectClassName}
            defaultValue={query.role ?? ""}
            id="user-role"
            name="role"
          >
            <option value="">{t("allRoles")}</option>
            {USER_ROLES.map((role) => (
              <option key={role} value={role}>
                {t(`roles.${role}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="user-status">{t("status")}</Label>
          <select
            className={selectClassName}
            defaultValue={query.status ?? ""}
            id="user-status"
            name="status"
          >
            <option value="">{t("allStatuses")}</option>
            <option value="active">{t("statusActive")}</option>
            <option value="banned">{t("statusBanned")}</option>
          </select>
        </div>
        <Button type="submit">
          <Search aria-hidden className="size-4" />
          {t("search")}
        </Button>
      </form>

      <p aria-live="polite" className="text-muted-foreground text-sm">
        {t("count", { count: result.total })}
      </p>

      {result.items.length > 0 && (
        <AdminTable
          caption={t("title")}
          columns={[
            { label: t("user") },
            { label: t("role") },
            { label: t("status") },
            { label: t("createdAt") },
            { label: t("actions"), className: "sr-only" },
          ]}
        >
          {result.items.map((user) => {
            const locked = lockReason(user);
            return (
              <tr key={user.id}>
                <Cell>
                  {user.clientId && !user.anonymized ? (
                    <Link
                      className="font-medium underline-offset-4 hover:underline"
                      href={`/staff/clients/${user.clientId}`}
                    >
                      {user.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{user.name}</span>
                  )}
                  <span className="text-muted-foreground block text-xs break-all">
                    {user.email}
                  </span>
                </Cell>
                <Cell>
                  <Badge
                    variant={user.role === "client" ? "outline" : "secondary"}
                  >
                    {t(`roles.${user.role}`)}
                  </Badge>
                </Cell>
                <Cell>
                  <div className="flex flex-wrap gap-1">
                    {user.banned && (
                      <Badge variant="destructive">
                        {user.banExpires
                          ? t("bannedUntil", {
                              date: format.dateTime(new Date(user.banExpires), {
                                dateStyle: "medium",
                                timeStyle: "short",
                              }),
                            })
                          : t("statusBanned")}
                      </Badge>
                    )}
                    {user.anonymized && (
                      <Badge variant="outline">{t("anonymized")}</Badge>
                    )}
                    {!user.emailVerified && !user.anonymized && (
                      <Badge variant="outline">{t("emailUnverified")}</Badge>
                    )}
                    {user.role !== "client" && (
                      <Badge variant="outline">
                        {user.twoFactorEnabled
                          ? t("twoFactorOn")
                          : t("twoFactorOff")}
                      </Badge>
                    )}
                  </div>
                  {user.banned && user.banReason && (
                    <span className="text-muted-foreground mt-1 block text-xs">
                      {t("banReason", { reason: user.banReason })}
                    </span>
                  )}
                </Cell>
                <Cell className="whitespace-nowrap">
                  {format.dateTime(new Date(user.createdAt), {
                    dateStyle: "medium",
                  })}
                </Cell>
                <Cell className="text-right whitespace-nowrap">
                  {locked ? (
                    <span className="text-muted-foreground text-xs">
                      {locked}
                    </span>
                  ) : (
                    <>
                      <UserRoleDialog disabled={demo} user={user} />
                      <UserBanDialog user={user} />
                    </>
                  )}
                </Cell>
              </tr>
            );
          })}
        </AdminTable>
      )}

      <Pagination
        hrefFor={(target) => ({
          pathname: "/admin/users",
          query: { ...filters, ...(target > 1 ? { page: target } : {}) },
        })}
        page={query.page}
        pages={pages}
      />
    </div>
  );
}
