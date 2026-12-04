import { z } from "zod";

import { apiHandler } from "@/server/http/api-handler";
import { roleSchema, setUserRole } from "@/server/users/roles";

export const PATCH = apiHandler({
  auth: "staff",
  roles: ["admin"],
  params: z.object({ id: z.string().min(1) }),
  body: z.object({ role: roleSchema }).strict(),
  rateLimit: { name: "admin-role", windowSeconds: 60, max: 20 },
  handler: ({ session, params, body, ip, request }) =>
    setUserRole(session, params.id, body.role, {
      ip,
      userAgent: request.headers.get("user-agent"),
    }),
});
