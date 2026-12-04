import { headers } from "next/headers";
import { cache } from "react";

import { getSession } from "@/server/auth/session";

/** Session for Server Components and Server Actions, once per request. */
export const getRequestSession = cache(async () => getSession(await headers()));
