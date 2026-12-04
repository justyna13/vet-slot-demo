import { z } from "zod";

import { apiHandler } from "@/server/http/api-handler";
import { resetStaffTwoFactor } from "@/server/users/roles";

export const DELETE = apiHandler({
  auth: "staff",
  roles: ["admin"],
  params: z.object({ id: z.string().min(1) }),
  rateLimit: { name: "admin-two-factor-reset", windowSeconds: 60, max: 10 },
  handler: async ({ session, params, ip, request }) => {
    await resetStaffTwoFactor(session, params.id, {
      ip,
      userAgent: request.headers.get("user-agent"),
    });
  },
});
