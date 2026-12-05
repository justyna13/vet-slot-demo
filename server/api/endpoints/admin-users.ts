import { z } from "zod";

import { UserRole } from "../../../generated/prisma/enums";
import {
  banUser,
  banUserSchema,
  listUsers,
  listUsersQuerySchema,
  unbanUser,
} from "../../users/manage";
import {
  roleSchema,
  resetStaffTwoFactor,
  setUserRole,
} from "../../users/roles";
import { endpoint } from "../endpoint";
import { idParams, paginated } from "../schemas";

const meta = ({ ip, request }: { ip: string; request: Request }) => ({
  ip,
  userAgent: request.headers.get("user-agent"),
});

export const listAllUsers = endpoint({
  method: "GET",
  path: "/admin/users",
  summary: "All accounts, filtered by e-mail or name, role and ban",
  tag: "Admin",
  auth: "staff",
  roles: ["admin"],
  query: listUsersQuerySchema,
  rateLimit: { name: "admin-read", windowSeconds: 60, max: 300 },
  response: paginated(
    z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      role: z.enum(UserRole),
      emailVerified: z.boolean(),
      twoFactorEnabled: z.boolean(),
      banned: z.boolean(),
      banReason: z.string().nullable(),
      banExpires: z.string().nullable(),
      createdAt: z.string(),
      /** Client profile id, for clients. */
      clientId: z.string().nullable(),
      anonymized: z.boolean(),
    }),
  ),
  handler: ({ query }) => listUsers(query),
});

const banStateSchema = z.object({
  id: z.string(),
  banned: z.boolean(),
  banReason: z.string().nullable(),
  banExpires: z.string().nullable(),
});

export const banAccount = endpoint({
  method: "POST",
  path: "/admin/users/{id}/ban",
  summary:
    "Block an account: ends its sessions and refuses sign-in (needs a sign-in younger than 15 minutes)",
  tag: "Admin",
  auth: "staff",
  roles: ["admin"],
  params: idParams,
  body: banUserSchema,
  errors: ["NOT_FOUND", "REAUTHENTICATION_REQUIRED"],
  rateLimit: { name: "admin-ban", windowSeconds: 60, max: 20 },
  response: banStateSchema,
  handler: (context) =>
    banUser(context.session, context.params.id, context.body, meta(context)),
});

export const unbanAccount = endpoint({
  method: "DELETE",
  path: "/admin/users/{id}/ban",
  summary: "Lift a ban (needs a sign-in younger than 15 minutes)",
  tag: "Admin",
  auth: "staff",
  roles: ["admin"],
  params: idParams,
  errors: ["NOT_FOUND", "REAUTHENTICATION_REQUIRED"],
  rateLimit: { name: "admin-ban", windowSeconds: 60, max: 20 },
  response: banStateSchema,
  handler: (context) =>
    unbanUser(context.session, context.params.id, meta(context)),
});

export const changeUserRole = endpoint({
  method: "PATCH",
  path: "/admin/users/{id}/role",
  summary: "Change a user's role (needs a sign-in younger than 15 minutes)",
  tag: "Admin",
  auth: "staff",
  roles: ["admin"],
  params: idParams,
  body: z.object({ role: roleSchema }).strict(),
  errors: ["NOT_FOUND", "REAUTHENTICATION_REQUIRED"],
  rateLimit: { name: "admin-role", windowSeconds: 60, max: 20 },
  response: z.object({ id: z.string(), role: roleSchema }),
  handler: (context) =>
    setUserRole(
      context.session,
      context.params.id,
      context.body.role,
      meta(context),
    ),
});

export const resetUserTwoFactor = endpoint({
  method: "DELETE",
  path: "/admin/users/{id}/two-factor",
  summary: "Reset a staff member's two-factor enrollment",
  tag: "Admin",
  auth: "staff",
  roles: ["admin"],
  params: idParams,
  errors: ["NOT_FOUND"],
  rateLimit: { name: "admin-two-factor-reset", windowSeconds: 60, max: 10 },
  handler: async (context) => {
    await resetStaffTwoFactor(
      context.session,
      context.params.id,
      meta(context),
    );
  },
});
