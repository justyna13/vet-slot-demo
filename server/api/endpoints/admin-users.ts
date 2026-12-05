import { z } from "zod";

import {
  roleSchema,
  resetStaffTwoFactor,
  setUserRole,
} from "../../users/roles";
import { endpoint } from "../endpoint";

const idParams = z.object({ id: z.string().min(1) });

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
  handler: ({ session, params, body, ip, request }) =>
    setUserRole(session, params.id, body.role, {
      ip,
      userAgent: request.headers.get("user-agent"),
    }),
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
  handler: async ({ session, params, ip, request }) => {
    await resetStaffTwoFactor(session, params.id, {
      ip,
      userAgent: request.headers.get("user-agent"),
    });
  },
});
